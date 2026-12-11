"""reclaim.city (Reclaim City Foundation): free, open GTFS-Realtime feeds for Indian bus networks.

Checked on 10 Dec 2026 from https://maps.reclaim.city/llms.txt and /<network>/llms.txt:
- open CORS, no API key; feeds rewritten every ~10-15 s
- they ask users to credit "reclaim.city" with a link to the map
- no formal licence document; the feed is third-party (reclaim.city does not publish the operators' own API)
"""
import time

from .base import Provider, ProviderInfo, Snapshot

OPERATORS = {"tgsrtc": "TGSRTC", "apsrtc": "APSRTC", "bengaluru": "BMTC", "mapsv2": "Chennai MTC", "delhi": "Delhi DTC + cluster",
             "mumbai": "BEST / TMT / KDMT / VVMT", "osrtc": "OSRTC", "hr": "Haryana Roadways", "tricity": "CTU", "amts": "AMTS / Janmarg"}


class ReclaimProvider(Provider):
    def __init__(self, network: str, base: str):
        self.base = base.rstrip("/")
        self.network = network
        self.info = ProviderInfo(id=f"reclaim:{network}", network=network, operator=OPERATORS.get(network, network.upper()),
                                 data_type="third_party_gps", attribution="reclaim.city", attribution_url=f"{self.base}/{network}/",
                                 licence="Free and open; credit “reclaim.city” with a link (no formal licence published)",
                                 notes="GPS positions and predictions are third-party; arrival times are estimates.")
        self._info_at = 0.0
        self._info = None

    async def fetch(self, client) -> Snapshot:
        url = f"{self.base}/{self.network}/rt/"
        try:
            r = await client.get(url + "vehicle_positions.json", timeout=20)
            r.raise_for_status()
            vp = r.json()
            tu = None
            try:
                r2 = await client.get(url + "trip_updates.json", timeout=20)
                if r2.status_code == 200:
                    tu = r2.json()
            except Exception:
                pass
            if time.time() - self._info_at > 60:
                self._info_at = time.time()
                try:
                    r3 = await client.get(url + "vehicles_info.json", timeout=20)
                    if r3.status_code == 200:
                        self._info = r3.json()
                except Exception:
                    pass
            ft = float(((vp or {}).get("header") or {}).get("timestamp") or 0) or None
            return Snapshot(self.network, self.info.id, True, feed_time=ft, vehicle_positions=vp, trip_updates=tu, vehicles_info=self._info)
        except Exception as e:  # network error, HTTP error, bad JSON
            return Snapshot(self.network, self.info.id, False, error=f"{type(e).__name__}: {e}"[:300])
