from ..config import settings
from .base import Provider
from .reclaim import ReclaimProvider


def build_providers() -> dict[str, Provider]:
    """One provider per network. Add official or private-operator providers here when they become available."""
    return {n: ReclaimProvider(n, settings.reclaim_base) for n in settings.networks}
