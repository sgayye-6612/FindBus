"""Settings come only from environment variables (or a .env file). Nothing secret is written in code."""
import os
from dataclasses import dataclass, field


def _load_dotenv(path: str = ".env") -> None:
    """Tiny .env reader so beginners don't need an extra package. Real environment variables win."""
    if not os.path.exists(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


@dataclass
class Settings:
    database_url: str = field(default_factory=lambda: os.getenv("DATABASE_URL", "sqlite:///./findbus.db"))
    jwt_secret: str = field(default_factory=lambda: os.getenv("JWT_SECRET", ""))
    jwt_days: int = field(default_factory=lambda: int(os.getenv("JWT_DAYS", "7")))
    frontend_url: str = field(default_factory=lambda: os.getenv("FRONTEND_URL", "http://localhost:8000"))
    cors_origins: list = field(default_factory=lambda: [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()])
    # e-mail (needed so that only real, reachable addresses can become accounts)
    smtp_host: str = field(default_factory=lambda: os.getenv("SMTP_HOST", ""))
    smtp_port: int = field(default_factory=lambda: int(os.getenv("SMTP_PORT", "587")))
    smtp_user: str = field(default_factory=lambda: os.getenv("SMTP_USER", ""))
    smtp_password: str = field(default_factory=lambda: os.getenv("SMTP_PASSWORD", ""))
    smtp_from: str = field(default_factory=lambda: os.getenv("SMTP_FROM", ""))
    # local development only: print e-mails to the server log instead of sending them
    dev_print_emails: bool = field(default_factory=lambda: _bool("DEV_PRINT_EMAILS", False))
    # look up the e-mail domain's mail servers (MX) before accepting a sign-up
    check_email_dns: bool = field(default_factory=lambda: _bool("CHECK_EMAIL_DNS", True))
    # live data
    networks: list = field(default_factory=lambda: [n.strip() for n in os.getenv("NETWORKS", "tgsrtc,apsrtc").split(",") if n.strip()])
    poll_seconds: int = field(default_factory=lambda: int(os.getenv("POLL_SECONDS", "15")))
    reclaim_base: str = field(default_factory=lambda: os.getenv("RECLAIM_BASE", "https://maps.reclaim.city"))
    start_poller: bool = field(default_factory=lambda: _bool("START_POLLER", True))
    # phone/browser notifications when the app is closed (Web Push). Make keys with:  python -m app.make_vapid
    vapid_public: str = field(default_factory=lambda: os.getenv("VAPID_PUBLIC_KEY", ""))
    vapid_private: str = field(default_factory=lambda: os.getenv("VAPID_PRIVATE_KEY", ""))
    vapid_subject: str = field(default_factory=lambda: os.getenv("VAPID_SUBJECT", "mailto:admin@example.com"))
    # AI assistant (optional). Without a key the app uses its built-in rule-based assistant.
    anthropic_api_key: str = field(default_factory=lambda: os.getenv("ANTHROPIC_API_KEY", ""))
    anthropic_base_url: str = field(default_factory=lambda: os.getenv("ANTHROPIC_BASE_URL", "https://api.anthropic.com"))
    assistant_model: str = field(default_factory=lambda: os.getenv("ASSISTANT_MODEL", "claude-haiku-5-5"))
    assistant_per_hour: int = field(default_factory=lambda: int(os.getenv("ASSISTANT_PER_HOUR", "60")))

    def check(self) -> None:
        if len(self.jwt_secret) < 32:
            raise RuntimeError("JWT_SECRET must be set to a random value of at least 32 characters (see .env.example).")

    @property
    def email_ready(self) -> bool:
        return bool(self.smtp_host and self.smtp_from) or self.dev_print_emails


settings = Settings()
