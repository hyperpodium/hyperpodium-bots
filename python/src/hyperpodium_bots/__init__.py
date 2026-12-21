"""HyperPodium bots kit: read API client, webhook verifier, agents-floor helpers (``hyperpodium_bots.floor``)."""

from .client import DEFAULT_BASE_URL, Client, paginate
from .errors import DEVELOPERS_URL, HyperPodiumError
from .webhook import DEFAULT_TOLERANCE_MS, construct_event, verify_webhook

__version__ = "0.1.1"
__all__ = [
    "DEFAULT_BASE_URL",
    "DEFAULT_TOLERANCE_MS",
    "DEVELOPERS_URL",
    "Client",
    "HyperPodiumError",
    "__version__",
    "construct_event",
    "paginate",
    "verify_webhook",
]
