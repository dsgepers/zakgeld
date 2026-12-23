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
    assert form['data_schema']({}) == {'tag_id': 'tag:tag-1', 'nfc_only': True, 'dashboard_language': 'auto'}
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


async def test_shared_dashboard_language_is_durable_and_defaults_to_auto(hass):
    from custom_components.zakgeld.settings import SETTINGS_KEY, async_get_settings, async_set_language
    assert await async_get_settings(hass) == {'dashboard_language': 'auto'}
    await async_set_language(hass, 'fr')
    hass.data.pop(SETTINGS_KEY)
    assert await async_get_settings(hass) == {'dashboard_language': 'fr'}
    with pytest.raises(ValueError):
        await async_set_language(hass, 'pt')
    assert await async_get_settings(hass) == {'dashboard_language': 'fr'}


async def test_language_option_is_shared_without_overwriting_child_nfc_settings(hass, terminal):
    from custom_components.zakgeld.config_flow import ZakgeldOptionsFlow
    from custom_components.zakgeld.settings import async_get_settings
    entry, _, _, _, _ = terminal
    other = SimpleNamespace(entry_id='other', options={'tag_id': 'tag-2', 'nfc_only': False})
    entries = {'test': entry, 'other': other}
    hass.config_entries = SimpleNamespace(async_get_known_entry=entries.__getitem__,
                                          async_entries=lambda domain: list(entries.values()))
    flow = ZakgeldOptionsFlow(); flow.hass = hass; flow.handler = 'test'
    result = await flow.async_step_init({'dashboard_language': 'es'})
    assert result['data'] == {'tag_id': 'tag-1', 'nfc_only': True}
    assert await async_get_settings(hass) == {'dashboard_language': 'es'}
    second = ZakgeldOptionsFlow(); second.hass = hass; second.handler = 'other'
    form = await second.async_step_init()
    assert form['data_schema']({}) == {'tag_id': 'tag:tag-2', 'nfc_only': False, 'dashboard_language': 'es'}


async def test_failed_language_save_keeps_previous_language(hass, monkeypatch):
    from custom_components.zakgeld.settings import async_get_settings, async_set_language
    from homeassistant.helpers.storage import Store
    await async_set_language(hass, 'de')
    monkeypatch.setattr(Store, 'async_save', AsyncMock(side_effect=OSError('disk full')))
    with pytest.raises(OSError):
        await async_set_language(hass, 'fr')
    assert await async_get_settings(hass) == {'dashboard_language': 'de'}


def test_home_assistant_translations_cover_every_supported_language():
    def leaves(value, prefix=''):
        result = {}
        for key, item in value.items():
            path = prefix + '.' + key
            if isinstance(item, dict):
                result.update(leaves(item, path))
            else:
                result[path] = item
        return result
    source = leaves(json.loads((COMPONENT / 'strings.json').read_text()))
    for language in ['en', 'nl', 'de', 'es', 'fr']:
        translated = leaves(json.loads((COMPONENT / 'translations' / f'{language}.json').read_text()))
        assert translated.keys() == source.keys(), language
        assert all(isinstance(value, str) and value for value in translated.values()), language


async def test_settings_endpoint_returns_forced_language_for_all_clients(hass, terminal):
    from custom_components.zakgeld import websocket_settings
    from custom_components.zakgeld.settings import async_set_language
    _, _, connection, replies, _ = terminal
    await async_set_language(hass, 'de')
    websocket_settings(hass, connection, {'id': 1})
    assert replies[-1] == {'dashboard_language': 'de'}
    await async_set_language(hass, 'auto')
    websocket_settings(hass, connection, {'id': 2})
    assert replies[-1] == {'dashboard_language': 'auto'}


@pytest.fixture
async def tag_options_flow(hass, terminal):
    from custom_components.zakgeld.config_flow import ZakgeldOptionsFlow
    from homeassistant.components.tag import TAG_DATA
    from homeassistant.helpers import entity_registry as er
    entry, _, _, _, _ = terminal
    hass.config_entries = SimpleNamespace(async_get_known_entry=lambda entry_id: entry,
                                          async_entries=lambda domain=None: [entry], async_wait_initialized=AsyncMock())
    from homeassistant.helpers import device_registry as dr
    dr.async_setup(hass)
    await dr.async_load(hass, load_empty=True)
    await er.async_load(hass, load_empty=True)
    registry = er.async_get(hass)
    registered = []
    hass.data[TAG_DATA] = SimpleNamespace(async_items=lambda: registered)
    flow = ZakgeldOptionsFlow(); flow.hass = hass; flow.handler = 'test'
    return flow, entry, registered, registry


def tag_selector(form):
    return next(value for key, value in form['data_schema'].schema.items() if key == 'tag_id')


async def test_tag_dropdown_uses_registered_tag_names_and_raw_ids(tag_options_flow):
    flow, entry, tags, registry = tag_options_flow
    tags.extend([{'id': 'tag-1'}, {'id': 'tag-2'}])
    first = registry.async_get_or_create('tag', 'tag', 'tag-1', original_name='Tag tag-1')
    registry.async_update_entity(first.entity_id, name='Allowance card')
    second = registry.async_get_or_create('tag', 'tag', 'tag-2', original_name='Spare card')
    form = await flow.async_step_init()
    field = tag_selector(form)
    assert field.config['mode'] == 'dropdown'
    choices = {option['value']: option['label'] for option in field.config['options']}
    assert choices['tag:tag-1'] == 'Allowance card'
    assert choices['tag:tag-2'] == 'Spare card'
    assert 'none' in choices
    assert form['data_schema']({})['tag_id'] == 'tag:tag-1'
    result = await flow.async_step_init({'tag_id': 'tag:tag-2'})
    assert result['data']['tag_id'] == 'tag-2'
    assert result['data']['nfc_only'] is True


async def test_unregistered_existing_tag_is_not_lost(tag_options_flow):
    flow, _, _, _ = tag_options_flow
    form = await flow.async_step_init()
    field = tag_selector(form)
    assert {option['value'] for option in field.config['options']} == {'none', 'tag:tag-1'}
    assert field('tag:tag-1') == 'tag:tag-1'
    result = await flow.async_step_init({'nfc_only': False})
    assert result['data']['tag_id'] == 'tag-1'


async def test_tag_dropdown_can_clear_assignment_without_changing_other_options(tag_options_flow):
    flow, _, _, _ = tag_options_flow
    form = await flow.async_step_init()
    assert tag_selector(form)('none') == 'none'
    result = await flow.async_step_init({'tag_id': 'none'})
    assert result['data'] == {'tag_id': '', 'nfc_only': True}


async def test_empty_tag_registry_still_allows_no_tag(tag_options_flow):
    flow, entry, _, _ = tag_options_flow
    entry.options = {'nfc_only': False}
    form = await flow.async_step_init()
    field = tag_selector(form)
    assert [option['value'] for option in field.config['options']] == ['none']
    assert form['data_schema']({})['tag_id'] == 'none'


async def test_tag_names_are_refreshed_each_time_options_are_opened(tag_options_flow):
    flow, _, tags, registry = tag_options_flow
    tags.append({'id': 'tag-1'})
    entity = registry.async_get_or_create('tag', 'tag', 'tag-1', original_name='Old name')
    await flow.async_step_init()
    registry.async_update_entity(entity.entity_id, name='New name')
    tags.append({'id': 'new-tag'})
    registry.async_get_or_create('tag', 'tag', 'new-tag', original_name='New card')
    form = await flow.async_step_init()
    choices = {option['value']: option['label'] for option in tag_selector(form).config['options']}
    assert choices['tag:tag-1'] == 'New name'
    assert choices['tag:new-tag'] == 'New card'


async def test_duplicate_tag_names_are_distinguishable(tag_options_flow):
    flow, _, tags, registry = tag_options_flow
    for identifier in ['tag-1', 'tag-2']:
        tags.append({'id': identifier})
        registry.async_get_or_create('tag', 'tag', identifier, original_name='Card')
    form = await flow.async_step_init()
    choices = {option['value']: option['label'] for option in tag_selector(form).config['options']}
    assert choices['tag:tag-1'] != choices['tag:tag-2']
    assert 'tag-1' in choices['tag:tag-1'] and 'tag-2' in choices['tag:tag-2']


async def test_tag_cannot_be_assigned_to_two_children(hass, tag_options_flow):
    flow, entry, _, _ = tag_options_flow
    other = SimpleNamespace(entry_id='other', options={'tag_id': 'taken'})
    hass.config_entries.async_entries = lambda domain: [entry, other]
    result = await flow.async_step_init({'tag_id': 'tag:taken'})
    assert result['errors'] == {'base': 'tag_in_use'}


async def test_different_children_can_keep_different_selected_tags(hass, tag_options_flow):
    from custom_components.zakgeld.config_flow import ZakgeldOptionsFlow
    flow, first, tags, registry = tag_options_flow
    tags.extend([{'id': 'tag-1'}, {'id': 'tag-2'}])
    for tag in tags:
        registry.async_get_or_create('tag', 'tag', tag['id'], original_name=tag['id'])
    second = SimpleNamespace(entry_id='other', options={'tag_id': '', 'nfc_only': False})
    entries = {'test': first, 'other': second}
    hass.config_entries.async_get_known_entry = entries.__getitem__
    hass.config_entries.async_entries = lambda domain=None: list(entries.values())
    saved_first = await flow.async_step_init({'tag_id': 'tag:tag-1'})
    first.options = saved_first['data']
    other = ZakgeldOptionsFlow(); other.hass = hass; other.handler = 'other'
    saved_second = await other.async_step_init({'tag_id': 'tag:tag-2'})
    second.options = saved_second['data']
    assert first.options['tag_id'] == 'tag-1'
    assert second.options['tag_id'] == 'tag-2'
    cleared = await other.async_step_init({'tag_id': 'none'})
    assert cleared['data']['tag_id'] == ''
    assert first.options['tag_id'] == 'tag-1'


@pytest.mark.parametrize('identifier', ['none', 'tag:legacy', ' raw id '])
async def test_special_tag_ids_round_trip_without_colliding_with_no_tag(tag_options_flow, identifier):
    flow, entry, tags, registry = tag_options_flow
    entry.options = {'tag_id': identifier}
    tags.append({'id': identifier})
    registry.async_get_or_create('tag', 'tag', identifier, original_name='Card')
    form = await flow.async_step_init()
    selected = form['data_schema']({})['tag_id']
    assert selected != 'none'
    result = await flow.async_step_init({'tag_id': selected})
    assert result['data']['tag_id'] == identifier
