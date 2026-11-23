import time

from .models import AuditLog


def record(db, actor, action, target=None, details=None, ip=None, ts=None):
    """Append an audit entry. `actor` is a Principal, a User, or None for the system."""
    db.add(
        AuditLog(
            ts=ts or time.time(),
            user_id=getattr(actor, "id", None),
            actor=getattr(actor, "email", None) or "system",
            action=action,
            target=None if target is None else str(target)[:120],
            details=details or None,
            ip=(ip or "")[:64] or None,
        )
    )
