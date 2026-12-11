"""Sends account e-mails. Verification by e-mail is how Find Bus knows an address really exists and belongs to the person."""
import logging
import smtplib
from email.message import EmailMessage

from .config import settings

log = logging.getLogger("findbus.mail")


class MailNotConfigured(Exception):
    pass


def send_mail(to: str, subject: str, text: str) -> None:
    if settings.smtp_host and settings.smtp_from:
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = settings.smtp_from, to, subject
        msg.set_content(text)
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
            s.starttls()
            if settings.smtp_user:
                s.login(settings.smtp_user, settings.smtp_password)
            s.send_message(msg)
        return
    if settings.dev_print_emails:
        # development only — never enable on a public server
        log.warning("DEV e-mail to %s | %s\n%s", to, subject, text)
        return
    raise MailNotConfigured()
