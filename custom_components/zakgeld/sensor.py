from babel.numbers import get_currency_precision
from homeassistant.components.sensor import SensorEntity, SensorDeviceClass
from .const import DOMAIN
from .entity import ZakgeldEntity


async def async_setup_entry(hass, entry, async_add_entities):
    _, account = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Balance(entry, account, "balance")])


class Balance(ZakgeldEntity, SensorEntity):
    _attr_translation_key = "balance"
    _attr_icon = "mdi:piggy-bank"
    _attr_device_class = SensorDeviceClass.MONETARY

    @property
    def native_value(self):
        return self.account.data["balance"] / 10 ** get_currency_precision(self.account.currency)

    @property
    def native_unit_of_measurement(self):
        return self.account.currency

    @property
    def extra_state_attributes(self):
        return {"account_id": self.entry.entry_id, "draft": self.account.data["draft"],
                "last_result": self.account.data["result"]}
