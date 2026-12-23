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
