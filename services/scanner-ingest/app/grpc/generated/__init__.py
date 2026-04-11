"""Generated protobuf bindings for scanner-ingest.

protoc emits sibling-style imports (``import sync_pb2``) instead of
package-relative imports (``from . import sync_pb2``), so we have to
make this directory importable as a top-level path. We do that by
prepending it to ``sys.path`` once, here, when the package first loads.

The generated ``*_pb2.py`` and ``*_pb2_grpc.py`` files are committed to
the repo (not generated at container build time) so a clean checkout
boots without grpcio-tools at runtime. To regenerate:

    cd services/scanner-ingest
    make proto

See ``services/scanner-ingest/README.md`` for the rationale (committed-
stub strategy vs build-time codegen).
"""

import os
import sys

_HERE = os.path.dirname(__file__)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

# Importing here forces the path shim to take effect before any caller
# touches the modules and provides the convenient
# ``from app.grpc.generated import sync_pb2`` form.
from . import common_pb2  # noqa: E402,F401
from . import fulfillment_pb2  # noqa: E402,F401
from . import fulfillment_pb2_grpc  # noqa: E402,F401
from . import sync_pb2  # noqa: E402,F401
from . import sync_pb2_grpc  # noqa: E402,F401
