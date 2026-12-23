"""One independent entry per child."""
from collections import Counter

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.components.tag import TAG_DATA
from homeassistant.helpers import entity_registry as er, selector
from .const import DOMAIN
from .ledger import currency_code, minor_units
from .settings import LANGUAGES, async_get_settings, async_set_language


def _tag_selection(tag_id):
    # Keep "none" distinct even from a registered tag literally named "none".
    return f"tag:{tag_id}" if tag_id else "none"


def _tag_choices(hass, current_tag):
    """List registered tag IDs using the names shown in Home Assistant's Tags UI."""
    collection = hass.data.get(TAG_DATA)
    tags = collection.async_items() if collection else []
    registry = er.async_get(hass) if tags else None
    labels = {}
    for tag in tags:
        tag_id = tag["id"]
        entity_id = registry.async_get_entity_id("tag", "tag", tag_id)
        entity = registry.async_get(entity_id) if entity_id else None
        labels[tag_id] = (entity.name or entity.original_name) if entity else tag_id
        labels[tag_id] = labels[tag_id] or tag_id
    # Keep an existing assignment selectable even if a reader uses an unregistered ID.
    if current_tag:
        labels.setdefault(current_tag, current_tag)
    counts = Counter(name.casefold() for name in labels.values())
    choices = [{"value": "none", "label": "No tag"}]
    for tag_id, name in sorted(labels.items(), key=lambda item: (item[1].casefold(), item[0])):
        label = f"{name} ({tag_id})" if counts[name.casefold()] > 1 else name
        choices.append({"value": _tag_selection(tag_id), "label": label})
    return choices


class ZakgeldConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            try:
                name = user_input["name"].strip()
                if not name:
                    raise ValueError("Naam ontbreekt")
                currency = currency_code(user_input["currency"])
                initial = minor_units(user_input["initial_balance"], currency, allow_zero=True)
                return self.async_create_entry(title=name, data={
                    "name": name, "currency": currency, "initial_balance": initial})
            except ValueError:
                errors["base"] = "invalid_input"
        return self.async_show_form(step_id="user", errors=errors, data_schema=vol.Schema({
            vol.Required("name"): str,
            vol.Required("currency", default=getattr(self.hass.config, "currency", None) or "EUR"): str,
            vol.Required("initial_balance", default="0.00"): str,
        }))

    @staticmethod
    def async_get_options_flow(config_entry):
        return ZakgeldOptionsFlow()


class ZakgeldOptionsFlow(config_entries.OptionsFlow):
    async def async_step_init(self, user_input=None):
        errors = {}
        settings = await async_get_settings(self.hass)
        if user_input is not None:
            selection = user_input.get("tag_id", _tag_selection(self.config_entry.options.get("tag_id", "")))
            tag = "" if selection == "none" else selection.removeprefix("tag:")
            if tag and any(e.entry_id != self.config_entry.entry_id and e.options.get("tag_id") == tag
                           for e in self.hass.config_entries.async_entries(DOMAIN)):
                errors["base"] = "tag_in_use"
            else:
                language = user_input.get("dashboard_language", settings["dashboard_language"])
                if language not in LANGUAGES:
                    return self.async_abort(reason="invalid_language")
                await async_set_language(self.hass, language)
                return self.async_create_entry(title="", data={
                    "tag_id": tag,
                    "nfc_only": user_input.get("nfc_only", self.config_entry.options.get("nfc_only", False)),
                })
        return self.async_show_form(step_id="init", errors=errors, data_schema=vol.Schema({
            vol.Required("tag_id", default=_tag_selection(self.config_entry.options.get("tag_id", ""))): selector.SelectSelector({
                "options": _tag_choices(self.hass, self.config_entry.options.get("tag_id", "")),
                "translation_key": "nfc_tag", "mode": selector.SelectSelectorMode.DROPDOWN,
            }),
            vol.Optional("nfc_only", default=self.config_entry.options.get("nfc_only", False)): bool,
            vol.Optional("dashboard_language", default=settings["dashboard_language"]): selector.SelectSelector({
                "options": list(LANGUAGES), "translation_key": "dashboard_language",
                "mode": selector.SelectSelectorMode.DROPDOWN,
            }),
        }))
