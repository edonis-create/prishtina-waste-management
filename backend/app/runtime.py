"""Process-wide singletons shared by the API and background tasks."""

from .link import Broker

broker = Broker()
clients: set = set()
