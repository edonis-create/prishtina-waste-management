import time

from fastapi import HTTPException, Query
from pydantic import BaseModel, ConfigDict

from ..security import client_ip

MAX_RANGE = 120 * 86400


class Input(BaseModel):
    model_config = ConfigDict(
        extra="forbid", allow_inf_nan=False, str_strip_whitespace=True
    )


def ip(request):
    return client_ip(request)


def time_range(
    start: float | None = Query(None, alias="from"),
    end: float | None = Query(None, alias="to"),
):
    """Reporting interval in Unix seconds; defaults to the last seven days."""
    end = time.time() if end is None else end
    start = end - 7 * 86400 if start is None else start
    if start >= end:
        raise HTTPException(422, "The start of the period must be before its end.")
    if end - start > MAX_RANGE:
        raise HTTPException(422, "Choose a period of at most 120 days.")
    return start, end


def page_args(page: int = Query(1, ge=1), size: int = Query(50, ge=1, le=500)):
    return page, size
