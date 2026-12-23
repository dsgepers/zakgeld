"""One independent entry per child."""
import voluptuous as vol
from homeassistant import config_entries
from .const import DOMAIN
from .ledger import currency_code, minor_units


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
        if user_input is not None:
            tag = user_input.get("tag_id", self.config_entry.options.get("tag_id", "")).strip()
            if tag and any(e.entry_id != self.config_entry.entry_id and e.options.get("tag_id") == tag
                           for e in self.hass.config_entries.async_entries(DOMAIN)):
                errors["base"] = "tag_in_use"
            else:
                return self.async_create_entry(title="", data={
                    "tag_id": tag,
                    "nfc_only": user_input.get("nfc_only", self.config_entry.options.get("nfc_only", False)),
                })
        return self.async_show_form(step_id="init", errors=errors, data_schema=vol.Schema({
            vol.Optional("tag_id", default=self.config_entry.options.get("tag_id", "")): str,
            vol.Optional("nfc_only", default=self.config_entry.options.get("nfc_only", False)): bool,
        }))
