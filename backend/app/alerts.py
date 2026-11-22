from sqlalchemy import select

from .models import Alert

SEVERITY = {
    "Overflow": "Critical",
    "Nearly full": "Warning",
    "Sensor offline": "Warning",
    "Low battery": "Warning",
    "Abnormal reading": "Critical",
    "Delayed telemetry": "Notice",
}


def flag(db, device, category, condition, ts):
    current = db.scalar(
        select(Alert).where(
            Alert.device == device, Alert.category == category, Alert.active.is_(True)
        )
    )
    if condition and current is None:
        db.add(
            Alert(device=device, category=category, severity=SEVERITY[category], ts=ts)
        )
        return True
    if not condition and current:
        current.active = False
        current.status = "Resolved"
    return False


def assess(db, bin, ts):
    opened = flag(db, bin.id, "Overflow", bin.fill >= 98, ts)
    opened |= flag(db, bin.id, "Nearly full", 80 <= bin.fill < 98, ts)
    opened |= flag(db, bin.id, "Low battery", bin.battery < 20, ts)
    return opened
