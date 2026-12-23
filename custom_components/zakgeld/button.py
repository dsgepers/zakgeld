from homeassistant.components.button import ButtonEntity
from homeassistant.exceptions import HomeAssistantError
from . import perform
from .const import DOMAIN
from .entity import ZakgeldEntity


async def async_setup_entry(hass, entry, async_add_entities):
    _, account = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Execute(entry, account, "execute")])


class Execute(ZakgeldEntity, ButtonEntity):
    _attr_name = "Transactie uitvoeren"
    _attr_icon = "mdi:contactless-payment"

    async def async_press(self):
        try:
            await perform(self.hass, "execute", {"account_id": self.entry.entry_id}, self._context)
        except ValueError as err:
            raise HomeAssistantError(str(err)) from err
