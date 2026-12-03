import getpass
import json
import os
import re
import tempfile
from pathlib import Path

target = Path.home() / '.config/prime-commercial/maya-sandbox.json'
if not os.isatty(0):
    raise SystemExit('Run interactively in Termux; keys are entered without echo.')
print('Enter newly rotated SANDBOX keys only. No production keys. Input is hidden.')
values = {'environment': 'sandbox'}
for product in ('checkout', 'wallet'):
    values[product] = {}
    for field, prefix in (('publicKey', 'pk-'), ('secretKey', 'sk-')):
        value = getpass.getpass(product + ' ' + field + ': ').strip()
        if not re.fullmatch(re.escape(prefix) + r'[A-Za-z0-9]+', value):
            raise SystemExit('Invalid key format; existing configuration was not changed.')
        values[product][field] = value
target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
descriptor, temporary = tempfile.mkstemp(prefix='.maya-sandbox-', dir=target.parent)
try:
    with os.fdopen(descriptor, 'w') as output:
        json.dump(values, output)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, target)
finally:
    if os.path.exists(temporary):
        os.unlink(temporary)
print('Saved sandbox keys in private Termux storage with mode 0600; no keys printed.')
