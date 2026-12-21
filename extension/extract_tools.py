"""Export the built-in offline content the studio reuses, without a server: what GET /api/psychology/units and
GET /api/philosophy/moral-dilemmas answer, and the German A1-A2 course that POST /api/language/seed installs
(language_de.py; its practice is normalized again in the browser). extension/apiShim.js serves them."""

import json
import sys
from pathlib import Path


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    import language_de
    import psychology

    print(json.dumps({"psychology": psychology.psychology_units(), "moral": psychology.moral_dilemmas(),
                      "german": language_de.unit_topics()}))
