"""Pocket money accounts, services and authenticated terminal panel."""
import logging
from pathlib import Path
import re
import voluptuous as vol
from babel.numbers import get_currency_precision
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.loader import async_get_integration
from .const import DOMAIN, PLATFORMS, SIGNAL
from .ledger import Account, LedgerError
from .settings import DEFAULT_SETTINGS, SETTINGS_KEY, async_get_settings

_LOGGER = logging.getLogger(__name__)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass, config):
    hass.data[DOMAIN] = {}
    await async_get_settings(hass)
    await hass.http.async_register_static_paths([StaticPathConfig(
        "/zakgeld-static", str(Path(__file__).parent / "frontend"), False)])
    websocket_api.async_register_command(hass, websocket_accounts)
    websocket_api.async_register_command(hass, websocket_settings)
    websocket_api.async_register_command(hass, websocket_action)

    async def handle(call):
        try:
            return await perform(hass, call.service, dict(call.data), call.context)
        except LedgerError as err:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key=err.code) from err
        except (ValueError, OSError) as err:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="transaction_failed") from err

    for service in ("prepare", "execute", "transact", "cancel"):
        fields = {vol.Required("account_id"): str}
        if service in ("prepare", "transact"):
            fields.update({vol.Required("amount"): vol.Any(str, int, float),
                           vol.Required("direction"): vol.In(["deposit", "withdraw"])})
        if service == "transact":
            fields[vol.Optional("request_id")] = str
        if service == "cancel":
            fields[vol.Optional("draft_id")] = str
        hass.services.async_register(DOMAIN, service, handle, schema=vol.Schema(fields))
    return True


async def async_setup_entry(hass, entry):
    store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}")
    account = Account(entry.data["currency"], store.async_save, entry.data["initial_balance"])
    saved = await store.async_load()
    if saved is not None:
        account.data = saved
    else:
        await store.async_save(account.data)
    hass.data[DOMAIN][entry.entry_id] = (entry, account)
    if not frontend.async_panel_exists(hass, DOMAIN):
        integration = await async_get_integration(hass, DOMAIN)
        version = str(integration.version)
        component_version = re.sub(r"[^a-z0-9_-]", "-", version.lower())
        await panel_custom.async_register_panel(hass, DOMAIN, f"zakgeld-panel-{component_version}",
            sidebar_title="Zakgeld", sidebar_icon="mdi:contactless-payment",
            module_url=f"/zakgeld-static/zakgeld-panel.js?v={version}")
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    async def tag_scanned(event):
        if entry.options.get("tag_id") and event.data.get("tag_id") == entry.options["tag_id"]:
            try:
                await perform(hass, "execute", {"account_id": entry.entry_id}, event.context)
            except ValueError as err:
                _LOGGER.info("NFC transaction rejected for %s: %s", entry.title, err)

    entry.async_on_unload(hass.bus.async_listen("tag_scanned", tag_scanned))
    return True


async def async_unload_entry(hass, entry):
    if await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        hass.data[DOMAIN].pop(entry.entry_id)
        if not hass.data[DOMAIN]:
            frontend.async_remove_panel(hass, DOMAIN)
        return True
    return False


async def async_remove_entry(hass, entry):
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}").async_remove()


async def perform(hass, action, data, context=None):
    account_id = data.pop("account_id")
    pair = hass.data[DOMAIN].get(account_id)
    if pair is None:
        raise LedgerError("account_not_found", "Rekening niet gevonden")
    _, account = pair
    try:
        if action == "prepare":
            await account.prepare(**data)
            return {"success": True, "prepared": True}
        if action == "cancel":
            return {"success": True, "cancelled": await account.cancel(**data)}
        result = await account.execute(**data)
        hass.bus.async_fire("zakgeld_transaction", {"account_id": account_id, **result}, context=context)
        return result
    finally:
        async_dispatcher_send(hass, SIGNAL + account_id)


@callback
@websocket_api.websocket_command({vol.Required("type"): "zakgeld/accounts"})
def websocket_accounts(hass, connection, msg):
    connection.send_result(msg["id"], [{"id": entry.entry_id, "name": entry.title,
        "currency": account.currency, "precision": get_currency_precision(account.currency),
        "nfc_only": entry.options.get("nfc_only", False),
        **account.data} for entry, account in hass.data[DOMAIN].values()])


@callback
@websocket_api.websocket_command({vol.Required("type"): "zakgeld/settings"})
def websocket_settings(hass, connection, msg):
    connection.send_result(msg["id"], dict(hass.data.get(SETTINGS_KEY, DEFAULT_SETTINGS)))


@websocket_api.websocket_command({vol.Required("type"): "zakgeld/action",
    vol.Required("action"): vol.In(["prepare", "execute", "transact", "cancel"]),
    vol.Required("account_id"): str, vol.Optional("amount"): vol.Any(str, float, int),
    vol.Optional("direction"): vol.In(["deposit", "withdraw"]), vol.Optional("request_id"): str,
    vol.Optional("draft_id"): str})
@websocket_api.async_response
async def websocket_action(hass, connection, msg):
    data = {k: v for k, v in msg.items() if k not in ("id", "type", "action")}
    action = msg["action"]
    required, optional = {
        "prepare": ({"account_id", "amount", "direction"}, set()),
        "transact": ({"account_id", "amount", "direction"}, {"request_id"}),
        "execute": ({"account_id"}, set()),
        "cancel": ({"account_id"}, {"draft_id"}),
    }[action]
    if not required <= data.keys() or not data.keys() <= required | optional:
        connection.send_error(msg["id"], "invalid_input", "Ongeldige transactie")
        return
    try:
        pair = hass.data[DOMAIN].get(data["account_id"])
        if pair and pair[0].options.get("nfc_only", False):
            if action == "execute":
                raise LedgerError("nfc_required", "Deze rekening wacht op NFC. Scan de tag om te betalen.")
            if action == "transact":
                action = "prepare"
                data.pop("request_id", None)
        result = await perform(hass, action, data, connection.context(msg))
        connection.send_result(msg["id"], result)
    except LedgerError as err:
        connection.send_error(msg["id"], err.code, str(err))
    except (ValueError, OSError) as err:
        connection.send_error(msg["id"], "transaction_failed", str(err))
