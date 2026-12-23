from homeassistant.helpers.entity import DeviceInfo, Entity
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from .const import DOMAIN, SIGNAL


class ZakgeldEntity(Entity):
    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, entry, account, key):
        self.entry = entry
        self.account = account
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)},
                                           name=entry.title, manufacturer="Zakgeld", model="Rekening")

    async def async_added_to_hass(self):
        self.async_on_remove(async_dispatcher_connect(
            self.hass, SIGNAL + self.entry.entry_id, self.async_write_ha_state))
