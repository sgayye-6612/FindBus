"""The integration layer: every source of live bus data is a Provider.

To add a source later (an official operator API, a private operator's GPS feed, another state),
write a class with the same `fetch()` and list it in providers/registry.py. The rest of the server
(caching, WebSocket updates, alerts) works unchanged."""
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
import time


@dataclass
class Snapshot:
    network: str
    provider: str
    ok: bool
    fetched_at: float = field(default_factory=time.time)
    feed_time: float | None = None
    vehicle_positions: dict | None = None   # GTFS-Realtime VehiclePositions, protobuf-JSON mapping
    trip_updates: dict | None = None        # GTFS-Realtime TripUpdates, protobuf-JSON mapping
    vehicles_info: dict | None = None       # extra bus details when the provider has them
    error: str | None = None

    def vehicle_count(self) -> int:
        return len((self.vehicle_positions or {}).get("entity", []) or [])


@dataclass
class ProviderInfo:
    id: str
    network: str
    operator: str
    data_type: str          # "third_party_gps" | "official_gps" | "timetable"
    attribution: str
    attribution_url: str
    licence: str
    notes: str = ""


class Provider(ABC):
    info: ProviderInfo

    @abstractmethod
    async def fetch(self, client) -> Snapshot: ...
