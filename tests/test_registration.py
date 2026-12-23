"""Regressions for missing Integrations cards and stale frontend module URLs."""
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from homeassistant import loader
from homeassistant.components import frontend
from homeassistant.components.config.config_entries import _async_matching_config_entries_json_fragments
from homeassistant.core import HomeAssistant

from custom_components.zakgeld import async_setup_entry

COMPONENT = Path(__file__).parents[1] / 'custom_components' / 'zakgeld'


@pytest.fixture
async def hass(tmp_path):
    instance = HomeAssistant(str(tmp_path))
    loader.async_setup(instance)
    yield instance
    await instance.async_block_till_done()
    await instance.async_stop(force=True)


def register_metadata(hass, version=None):
    manifest = json.loads((COMPONENT / 'manifest.json').read_text())
    if version:
        manifest['version'] = version
    integration = loader.Integration(hass, 'custom_components.zakgeld', COMPONENT, manifest)
    hass.data[loader.DATA_INTEGRATIONS]['zakgeld'] = integration
    return integration


async def test_account_is_in_integrations_list_instead_of_helpers(hass):
    register_metadata(hass)
    entry = SimpleNamespace(domain='zakgeld', as_json_fragment={'entry_id': 'nova', 'title': 'Nova'})
    hass.config_entries = SimpleNamespace(async_entries=lambda domain: [entry])
    integrations = await _async_matching_config_entries_json_fragments(
        hass, ['hub', 'service', 'device', 'virtual', 'system', 'entity'], 'zakgeld')
    helpers = await _async_matching_config_entries_json_fragments(hass, ['helper'], 'zakgeld')
    assert integrations == [{'entry_id': 'nova', 'title': 'Nova'}]
    assert helpers == []


async def test_dashboard_uses_active_release_version_in_script_url(hass):
    register_metadata(hass, version='9.8.7')
    hass.data['zakgeld'] = {}
    hass.config_entries = SimpleNamespace(async_forward_entry_setups=AsyncMock())
    entry = SimpleNamespace(entry_id='nova', title='Nova', data={'currency': 'EUR', 'initial_balance': 1000},
                            options={}, async_on_unload=lambda callback: None)
    assert await async_setup_entry(hass, entry)
    panel = hass.data[frontend.DATA_PANELS]['zakgeld']
    assert panel.config['_panel_custom']['module_url'] == '/zakgeld-static/zakgeld-panel.js?v=9.8.7'

    assert panel.config['_panel_custom']['name'] == 'zakgeld-panel-9-8-7'


@pytest.fixture
async def terminal(hass):
    from custom_components.zakgeld.ledger import Account
    from homeassistant.core import Context
    account = Account('EUR', AsyncMock(), initial=500)
    entry = SimpleNamespace(entry_id='test', title='Test child', options={'nfc_only': True, 'tag_id': 'tag-1'})
    hass.data['zakgeld'] = {'test': (entry, account)}
    replies, errors = [], []
    connection = SimpleNamespace(send_result=lambda key, result: replies.append(result),
                                 send_error=lambda key, code, message: errors.append((code, message)),
                                 context=lambda message: Context())
    return entry, account, connection, replies, errors


@pytest.mark.parametrize('direction', ['deposit', 'withdraw'])
async def test_nfc_only_terminal_prepares_instead_of_booking(hass, terminal, direction):
    from custom_components.zakgeld import websocket_action
    _, account, connection, replies, errors = terminal
    await websocket_action.__wrapped__(hass, connection, {'id': 1, 'type': 'zakgeld/action',
        'action': 'transact', 'account_id': 'test', 'amount': '1.25', 'direction': direction,
        'request_id': 'old-client'})
    assert not errors
    assert replies == [{'success': True, 'prepared': True}]
    assert account.data['balance'] == 500
    assert account.data['history'] == []
    assert account.data['draft']['direction'] == direction
    assert account.data['draft']['amount'] == 125


async def test_terminal_execute_is_blocked_but_automation_button_still_works(hass, terminal):
    from custom_components.zakgeld import websocket_action
    from custom_components.zakgeld.button import Execute
    entry, account, connection, replies, errors = terminal
    await account.prepare('1', 'withdraw')
    await websocket_action.__wrapped__(hass, connection, {'id': 1, 'type': 'zakgeld/action',
        'action': 'execute', 'account_id': 'test'})
    assert errors and 'NFC' in errors[0][1]
    assert not replies
    assert account.data['balance'] == 500
    button = Execute(entry, account, 'execute')
    button.hass = hass
    await button.async_press()
    assert account.data['balance'] == 400
    assert account.data['draft'] is None


async def test_terminal_cancel_does_not_book_or_fire_transaction_event(hass, terminal):
    from custom_components.zakgeld import websocket_action
    _, account, connection, replies, errors = terminal
    await account.prepare('1', 'deposit')
    events = []
    hass.bus.async_listen('zakgeld_transaction', events.append)
    await websocket_action.__wrapped__(hass, connection, {'id': 1, 'type': 'zakgeld/action',
        'action': 'cancel', 'account_id': 'test', 'draft_id': account.data['draft']['id']})
    await hass.async_block_till_done()
    assert not errors
    assert replies == [{'success': True, 'cancelled': True}]
    assert account.data['draft'] is None
    assert account.data['balance'] == 500
    assert events == []


async def test_account_payload_reports_live_nfc_setting(hass, terminal):
    from custom_components.zakgeld import websocket_accounts
    entry, _, connection, replies, _ = terminal
    websocket_accounts(hass, connection, {'id': 1})
    assert replies[-1][0]['nfc_only'] is True
    entry.options = {'nfc_only': False}
    websocket_accounts(hass, connection, {'id': 2})
    assert replies[-1][0]['nfc_only'] is False


async def test_nfc_option_save_keeps_tag_and_supports_disabling(hass, terminal):
    from custom_components.zakgeld.config_flow import ZakgeldOptionsFlow
    entry, _, _, _, _ = terminal
    hass.config_entries = SimpleNamespace(async_get_known_entry=lambda entry_id: entry,
                                          async_entries=lambda domain: [entry])
    flow = ZakgeldOptionsFlow()
    flow.hass = hass
    flow.handler = 'test'
    form = await flow.async_step_init()
    assert form['data_schema']({}) == {'tag_id': 'tag-1', 'nfc_only': True}
    result = await flow.async_step_init({'nfc_only': False})
    assert result['data'] == {'tag_id': 'tag-1', 'nfc_only': False}


async def test_normal_mode_still_books_directly(hass, terminal):
    from custom_components.zakgeld import websocket_action
    entry, account, connection, replies, errors = terminal
    entry.options = {}
    await websocket_action.__wrapped__(hass, connection, {'id': 1, 'type': 'zakgeld/action',
        'action': 'transact', 'account_id': 'test', 'amount': '1', 'direction': 'withdraw'})
    assert not errors
    assert replies[0]['success'] is True
    assert account.data['balance'] == 400
    assert account.data['draft'] is None


@pytest.mark.parametrize('action,extra', [
    ('cancel', {'amount': '1'}), ('execute', {'draft_id': 'stale'}),
    ('prepare', {'request_id': 'ignored'}),
])
async def test_invalid_action_fields_cannot_bypass_terminal_rules(hass, terminal, action, extra):
    from custom_components.zakgeld import websocket_action
    _, account, connection, replies, errors = terminal
    await websocket_action.__wrapped__(hass, connection, {'id': 1, 'type': 'zakgeld/action',
        'action': action, 'account_id': 'test', **extra})
    assert errors[0][0] == 'invalid_input'
    assert not replies
    assert account.data['balance'] == 500
    assert account.data['draft'] is None
