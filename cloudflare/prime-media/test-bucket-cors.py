import copy
import runpy
from pathlib import Path

repair = runpy.run_path(str(Path(__file__).with_name('update-bucket-cors.py')))['upload_policy']
existing = {'rules': [{'allowed': {'methods': ['PUT'], 'origins': ['https://app8830494959.tgcloud.ai', 'http://127.0.0.1:4193'], 'headers': ['Content-Type']}, 'exposeHeaders': ['ETag'], 'maxAgeSeconds': 3600}, {'allowed': {'methods': ['GET'], 'origins': ['https://other.example']}, 'id': 'retain-custom-rule'}]}
before = copy.deepcopy(existing)
after = repair(existing)
assert existing == before, 'Planning must not mutate the input or backup'
assert after['rules'][1] == before['rules'][1], 'Unrelated rules must survive'
assert after['rules'][0]['allowed']['origins'] == before['rules'][0]['allowed']['origins'] + ['https://localhost']
assert after['rules'][0]['allowed']['methods'] == ['PUT']
assert after['rules'][0]['allowed']['headers'] == ['Content-Type']
assert after['rules'][0]['exposeHeaders'] == ['ETag']
assert repair(after) == after, 'Repair must be idempotent'
missing_etag = copy.deepcopy(existing)
missing_etag['rules'][0]['exposeHeaders'] = ['Content-Length']
assert repair(missing_etag)['rules'][0]['exposeHeaders'] == ['Content-Length', 'ETag']
no_upload = {'rules': [existing['rules'][1]]}
added = repair(no_upload)
assert added['rules'][0] == no_upload['rules'][0]
assert added['rules'][1]['allowed']['origins'] == ['https://localhost']
assert added['rules'][1]['allowed']['methods'] == ['PUT']
assert added['rules'][1]['exposeHeaders'] == ['ETag']
for bad in [None, {}, {'rules': None}, {'rules': [{'allowed': {'methods': ['PUT'], 'headers': ['Content-Type'], 'origins': None}}]}]:
    try:
        repair(bad)
    except RuntimeError:
        pass
    else:
        raise AssertionError('Unexpected policy accepted')
print('PASS: Android upload CORS, exact origins, ETag exposure, preserved custom rules, immutable planning and idempotent repair.')
