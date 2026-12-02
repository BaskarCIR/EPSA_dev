"""The installed stripe package, for tests that must exercise real StripeObject behaviour.

tests/conftest.py replaces `stripe` with a MagicMock for the whole suite, which hides bugs such as
calling dict methods on stripe-python 15 objects. `real_stripe()` swaps the real package into
sys.modules and into the given modules' `stripe` attribute for the duration of a test.
"""

import sys
from contextlib import contextmanager
from unittest.mock import patch

_real_modules: dict = {}


def _stripe_modules():
    return {k: v for k, v in sys.modules.items() if k == "stripe" or k.startswith("stripe.")}


@contextmanager
def real_stripe(*using_modules):
    stub = _stripe_modules()
    for name in stub:
        del sys.modules[name]
    sys.modules.update(_real_modules)
    try:
        import stripe

        with patch.multiple(stripe, api_key="sk_test_unit"):
            patches = [patch.object(m, "stripe", stripe) for m in using_modules]
            for p in patches:
                p.start()
            try:
                yield stripe
            finally:
                for p in patches:
                    p.stop()
    finally:
        _real_modules.update(_stripe_modules())
        for name in _stripe_modules():
            del sys.modules[name]
        sys.modules.update(stub)
