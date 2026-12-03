import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('cloud_config', ROOT / 'cloudflare/prime-media/configure-preview.py')
config = importlib.util.module_from_spec(spec)
spec.loader.exec_module(config)
values = config.source_values()
account, token = values['ACCOUNT_ID'], values['API_TOKEN']
if account != 'd05650641a3e7b523f9dce2638ecea18':
    raise RuntimeError('Unexpected Cloudflare account')
base = f'/accounts/{account}'
databases = config.api('GET', base + '/d1/database?name=prime-maya-receipts', token)
database = next((row for row in databases if row['name'] == 'prime-maya-receipts'), None)
if database is None:
    database = config.api('POST', base + '/d1/database', token, {'name': 'prime-maya-receipts'})
database_id = database['uuid']
results = config.api('POST', base + f'/d1/database/{database_id}/query', token, {
    'sql': (ROOT / 'cloudflare/prime-maya/schema.sql').read_text(),
})
if any(not result.get('success', False) for result in results):
    raise RuntimeError('Receipt schema creation failed')
metadata = {
    'main_module': 'worker.mjs', 'compatibility_date': '2026-12-01',
    'bindings': [{'name': 'MAYA_EVENTS', 'type': 'd1', 'id': database_id}],
}
test_config = Path.home() / '.config/prime-commercial/maya-sandbox-test.json'
if test_config.exists():
    if test_config.stat().st_mode & 0o077:
        raise RuntimeError('Test configuration must be private')
    metadata['bindings'].append({'name': 'SANDBOX_TEST_CONFIG', 'type': 'plain_text', 'text': test_config.read_text()})
metadata['keep_bindings'] = ['secret_text']
path = base + '/workers/scripts/prime-maya-webhook'
config.multipart_upload(path, token, metadata, ROOT / 'cloudflare/prime-maya/src/index.mjs')
config.api('POST', path + '/subdomain', token, {'enabled': True, 'previews_enabled': False})
subdomain = config.api('GET', base + '/workers/subdomain', token)['subdomain']
print(json.dumps({'worker': 'prime-maya-webhook', 'databaseId': database_id,
    'sandboxUrl': f'https://prime-maya-webhook.{subdomain}.workers.dev/webhooks/maya/sandbox',
    'productionUrl': f'https://prime-maya-webhook.{subdomain}.workers.dev/webhooks/maya/production',
    'mode': 'receipt-only', 'settlementEnabled': False}, indent=2))
