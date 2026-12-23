"""Shared terminal settings, independent from individual child accounts."""
import asyncio

from homeassistant.helpers.storage import Store

from .const import DOMAIN

SETTINGS_KEY = f"{DOMAIN}_settings"
STORAGE_KEY = f"{DOMAIN}.settings"
DEFAULT_SETTINGS = {"dashboard_language": "auto"}
LANGUAGES = ("auto", "en", "nl", "de", "es", "fr")


def _lock(hass):
    return hass.data.setdefault(f"{SETTINGS_KEY}_lock", asyncio.Lock())


async def async_get_settings(hass):
    async with _lock(hass):
        if SETTINGS_KEY not in hass.data:
            saved = await Store(hass, 1, STORAGE_KEY).async_load() or {}
            language = saved.get("dashboard_language", "auto")
            hass.data[SETTINGS_KEY] = {"dashboard_language": language if language in LANGUAGES else "auto"}
        return dict(hass.data[SETTINGS_KEY])


async def async_set_language(hass, language):
    if language not in LANGUAGES:
        raise ValueError("Unsupported dashboard language")
    async with _lock(hass):
        settings = {"dashboard_language": language}
        await Store(hass, 1, STORAGE_KEY).async_save(settings)
        hass.data[SETTINGS_KEY] = settings
