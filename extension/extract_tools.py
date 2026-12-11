"""Export only the built-in psychology units and philosophy dilemmas, without a server."""

import json
import sys
from pathlib import Path


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    import psychology

    print(json.dumps({**psychology.psychology_units(), **psychology.moral_dilemmas()}))
