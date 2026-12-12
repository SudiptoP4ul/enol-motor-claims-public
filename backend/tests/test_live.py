"""Live updates: an event published from a worker thread reaches every connected handler."""

import asyncio
import json
import threading

from app.services.live import EventHub


class FakeSocket:
    def __init__(self):
        self.received: list[dict] = []

    async def send_text(self, text: str) -> None:
        self.received.append(json.loads(text))


class BrokenSocket:
    async def send_text(self, text: str) -> None:
        raise ConnectionError("gone")


def test_event_from_a_thread_reaches_connected_handlers():
    async def scenario():
        hub = EventHub()
        hub.attach_loop(asyncio.get_running_loop())
        good, gone = FakeSocket(), BrokenSocket()
        hub.add(good)
        hub.add(gone)

        # Background work (e.g. a new customer claim) publishes from another thread.
        thread = threading.Thread(target=hub.publish, args=({"type": "claim.created", "claim_id": "CLM-1"},))
        thread.start()
        thread.join()
        await asyncio.sleep(0.05)

        assert good.received == [{"type": "claim.created", "claim_id": "CLM-1"}]
        assert gone not in hub._sockets  # dropped connections are cleaned up

    asyncio.run(scenario())


def test_render_short_names_become_full_addresses():
    from app.main import full_address
    assert full_address("enol-web-lia5") == "https://enol-web-lia5.onrender.com"
    assert full_address("http://localhost:5173") == "http://localhost:5173"
    assert full_address("example.com") == "https://example.com"
