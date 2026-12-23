"""Exercise the real ledger without importing Home Assistant's integration loader."""
import asyncio
import importlib.util
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location('ledger', Path(__file__).parents[1] / 'custom_components/zakgeld/ledger.py')
ledger = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ledger)


@pytest.fixture
def account():
    async def save(data):
        pass
    return ledger.Account('EUR', save)


@pytest.mark.parametrize('bad', ['NaN', 'Infinity', '-1', '0', '0.001', '1e500', True, '', None])
def test_invalid_money(bad):
    with pytest.raises(ValueError):
        ledger.minor_units(bad, 'EUR')


def test_precision_and_currency():
    assert ledger.minor_units('2,50', 'EUR') == 250
    assert ledger.minor_units('5', 'JPY') == 5
    assert ledger.minor_units('1.234', 'KWD') == 1234
    assert ledger.currency_code(' eur ') == 'EUR'
    with pytest.raises(ValueError):
        ledger.currency_code('NOPE')


async def test_exact_balance_and_overdraft(account):
    for _ in range(10):
        await account.execute('0.10', 'deposit')
    assert account.data['balance'] == 100
    with pytest.raises(ValueError, match='Onvoldoende'):
        await account.execute('1.01', 'withdraw')
    assert account.data['balance'] == 100
    assert account.data['result']['success'] is False
    await account.execute('1', 'withdraw')
    assert account.data['balance'] == 0


async def test_concurrent_withdrawals(account):
    await account.execute('5', 'deposit')
    results = await asyncio.gather(*(account.execute('3', 'withdraw') for _ in range(2)), return_exceptions=True)
    assert sum(isinstance(x, ValueError) for x in results) == 1
    assert account.data['balance'] == 200


async def test_nfc_once_and_expiry(account):
    await account.prepare('5', 'deposit')
    await account.execute()
    with pytest.raises(ValueError, match='eerst'):
        await account.execute()
    assert account.data['balance'] == 500
    account.clock = lambda: 100
    await account.prepare('1', 'withdraw')
    account.clock = lambda: 401
    with pytest.raises(ValueError):
        await account.execute()
    assert account.data['balance'] == 500


async def test_duplicate_request(account):
    await account.execute('1', 'deposit', 'same-request')
    result = await account.execute('1', 'deposit', 'same-request')
    assert result['duplicate'] is True
    assert account.data['balance'] == 100


async def test_failed_storage_does_not_change_state(account):
    async def fail(data):
        raise OSError('disk full')
    account.save = fail
    with pytest.raises(OSError):
        await account.execute('3', 'deposit')
    assert account.data['balance'] == 0
    assert account.data['history'] == []


async def test_restart_and_isolation(account):
    saved = None
    async def save(data):
        nonlocal saved
        saved = data
    account.save = save
    await account.execute('4.25', 'deposit')
    restored = ledger.Account('EUR', save)
    restored.data = saved
    await restored.execute('0.25', 'withdraw')
    assert restored.data['balance'] == 400
    other = ledger.Account('EUR', save)
    assert other.data['balance'] == 0


async def test_history_bound(account):
    for _ in range(105):
        await account.execute('1', 'deposit')
    assert len(account.data['history']) == 100
    assert account.data['balance'] == 10500


async def test_cancel_prevents_later_nfc_execution(account):
    await account.prepare('2.50', 'deposit')
    assert await account.cancel() is True
    assert account.data['draft'] is None
    assert account.data['history'] == []
    assert account.data['balance'] == 0
    assert await account.cancel() is False
    with pytest.raises(ValueError, match='eerst'):
        await account.execute()


async def test_cancel_cannot_erase_a_replacement_payment(account):
    await account.prepare('1', 'deposit')
    old_id = account.data['draft']['id']
    await account.prepare('3', 'deposit')
    with pytest.raises(ValueError, match='gewijzigd'):
        await account.cancel(old_id)
    assert account.data['draft']['amount'] == 300
    await account.execute()
    assert account.data['balance'] == 300


async def test_cancellation_storage_error_keeps_prepared_payment(account):
    await account.prepare('2', 'deposit')
    async def fail(data):
        raise OSError('disk full')
    account.save = fail
    with pytest.raises(OSError):
        await account.cancel()
    assert account.data['draft']['amount'] == 200


async def test_cancel_and_scan_are_serialized(account):
    await account.prepare('1', 'deposit')
    results = await asyncio.gather(account.cancel(), account.execute(), return_exceptions=True)
    assert results[0] is True
    assert isinstance(results[1], ValueError)
    assert account.data['balance'] == 0
