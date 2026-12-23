"""Integer money and durable, serialized account operations (no HA dependency)."""
import asyncio
from copy import deepcopy
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from uuid import uuid4

from babel.numbers import get_currency_precision, list_currencies


class LedgerError(ValueError):
    """An accounting failure with a stable key for translated user feedback."""
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def currency_code(value):
    code = str(value).strip().upper()
    if code not in list_currencies():
        raise LedgerError("invalid_currency", "Kies een geldige ISO-valuta, bijvoorbeeld EUR")
    return code


def minor_units(value, currency, allow_zero=False):
    try:
        amount = Decimal(str(value).replace(",", "."))
        scaled = amount * 10 ** get_currency_precision(currency)
        if not scaled.is_finite() or scaled < 0 or scaled > 10**12:
            raise LedgerError("invalid_amount", "Ongeldig bedrag")
        if scaled != scaled.to_integral_value() or (not allow_zero and scaled == 0):
            raise LedgerError("amount_precision", "Vul een positief bedrag in met de juiste decimalen")
        return int(scaled)
    except (InvalidOperation, TypeError) as err:
        raise LedgerError("invalid_amount", "Ongeldig bedrag") from err


class Account:
    def __init__(self, currency, save, initial=0, clock=None):
        self.currency = currency
        self.save = save
        self.clock = clock or (lambda: datetime.now(timezone.utc).timestamp())
        self.lock = asyncio.Lock()
        self.data = {"balance": initial, "history": [], "draft": None, "result": None}

    async def commit(self, data):
        # Publish only after storage succeeds; a failed write cannot change memory.
        await self.save(deepcopy(data))
        self.data = data

    async def prepare(self, amount, direction):
        units = minor_units(amount, self.currency)
        self.validate_direction(direction)
        async with self.lock:
            data = deepcopy(self.data)
            data["draft"] = {"amount": units, "direction": direction,
                             "id": uuid4().hex, "expires": self.clock() + 300}
            data["result"] = None
            await self.commit(data)

    async def cancel(self, draft_id=None):
        async with self.lock:
            draft = self.data["draft"]
            if draft is None:
                return False
            if draft_id is not None and draft["id"] != draft_id:
                raise LedgerError("draft_changed", "De klaargezette betaling is gewijzigd. Controleer het bedrag opnieuw.")
            data = deepcopy(self.data)
            data.update(draft=None, result=None)
            await self.commit(data)
            return True

    @staticmethod
    def validate_direction(direction):
        if direction not in ("deposit", "withdraw"):
            raise LedgerError("invalid_direction", "Kies bijschrijven of afschrijven")

    async def execute(self, amount=None, direction=None, request_id=None):
        async with self.lock:
            data = deepcopy(self.data)
            if request_id:
                previous = next((x for x in data["history"] if x["id"] == request_id), None)
                if previous:
                    return {"success": True, "duplicate": True, **previous}
            if amount is None:
                draft = data["draft"]
                if not draft or draft["expires"] <= self.clock():
                    raise LedgerError("draft_expired", "Zet eerst een bedrag klaar (maximaal 5 minuten geldig)")
                units, direction, request_id = draft["amount"], draft["direction"], draft["id"]
            else:
                units = minor_units(amount, self.currency)
            self.validate_direction(direction)
            if direction == "withdraw" and units > data["balance"]:
                data["result"] = {"success": False, "code": "insufficient_funds", "message": "Onvoldoende saldo", "time": self.clock()}
                await self.commit(data)
                raise LedgerError("insufficient_funds", "Onvoldoende saldo")
            balance = data["balance"] + (units if direction == "deposit" else -units)
            if balance > 10**12:
                raise LedgerError("balance_limit", "Het maximale saldo is bereikt")
            item = {"id": request_id or uuid4().hex, "amount": units, "direction": direction,
                    "balance": balance, "time": self.clock()}
            data.update(balance=balance, draft=None,
                        history=[item, *data["history"]][:100],
                        result={"success": True, "code": "transaction_success", "message": "Transactie geslaagd", "time": self.clock()})
            await self.commit(data)
            return {"success": True, **item}
