from sqlalchemy import select

from .models import Alert

SEVERITY = {
    "Overflow": "critical",
    "Nearly full": "warning",
    "Sensor offline": "warning",
    "Low battery": "warning",
    "Abnormal reading": "critical",
    "Delayed telemetry": "notice",
    # Field reports raised by drivers
    "Damaged container": "warning",
    "Blocked access": "warning",
    "Illegal dumping": "warning",
    "Other issue": "notice",
}
SYSTEM_CATEGORIES = [
    "Overflow",
    "Nearly full",
    "Sensor offline",
    "Low battery",
    "Abnormal reading",
    "Delayed telemetry",
]
FIELD_CATEGORIES = [
    "Damaged container",
    "Blocked access",
    "Illegal dumping",
    "Other issue",
]


def flag(db, device, category, condition, ts):
    """Open an alert when a condition starts; resolve it automatically when it clears."""
    current = db.scalar(
        select(Alert).where(
            Alert.device == device, Alert.category == category, Alert.active.is_(True)
        )
    )
    if condition and current is None:
        db.add(
            Alert(
                device=device,
                category=category,
                severity=SEVERITY[category],
                ts=ts,
                source="system",
            )
        )
        return True
    if not condition and current:
        current.active = False
        current.status = "resolved"
        current.resolved_at = ts
    return False


def assess(db, bin, ts):
    opened = flag(db, bin.id, "Overflow", bin.fill >= 98, ts)
    opened |= flag(db, bin.id, "Nearly full", 80 <= bin.fill < 98, ts)
    opened |= flag(db, bin.id, "Low battery", bin.battery < 20, ts)
    return opened


def clear_all(db, device, ts):
    """Resolve every active system alert of a retired container."""
    for a in db.scalars(
        select(Alert).where(Alert.device == device, Alert.active.is_(True))
    ):
        a.active, a.status, a.resolved_at = False, "resolved", ts
