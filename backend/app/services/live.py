"""Live updates: tells open handler pages when a claim changes."""

import asyncio
import json
from typing import Any

from fastapi import WebSocket


class EventHub:
    def __init__(self) -> None:
        self._sockets: set[WebSocket] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def attach_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        """Called once at startup so events can be sent from worker threads."""
        self._loop = loop

    def add(self, socket: WebSocket) -> None:
        self._sockets.add(socket)

    def remove(self, socket: WebSocket) -> None:
        self._sockets.discard(socket)

    async def _broadcast(self, message: str) -> None:
        for socket in list(self._sockets):
            try:
                await socket.send_text(message)
            except Exception:  # the connection has gone away
                self._sockets.discard(socket)

    def publish(self, event: dict[str, Any]) -> None:
        """Send an event to every connected handler. Safe to call from any thread."""
        if self._loop is None or not self._sockets:
            return
        asyncio.run_coroutine_threadsafe(self._broadcast(json.dumps(event)), self._loop)


hub = EventHub()
