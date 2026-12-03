#!/usr/bin/env python3
"""Repair Android direct-upload CORS without replacing unrelated bucket rules."""
import argparse
import copy
import importlib.util
import json
from pathlib import Path

ANDROID_ORIGIN = 'https://localhost'


def upload_policy(current):
    result = copy.deepcopy(current)
    if not isinstance(result, dict) or not isinstance(result.get('rules'), list):
        raise RuntimeError('Unexpected bucket CORS policy; refusing update.')
    for rule in result['rules']:
        allowed = rule.get('allowed', {})
        methods = allowed.get('methods', [])
        headers = [h.lower() for h in allowed.get('headers', [])]
        if 'PUT' not in methods or not ('content-type' in headers or '*' in headers):
            continue
        origins = allowed.get('origins')
        if not isinstance(origins, list):
            raise RuntimeError('Unexpected allowed origins; refusing update.')
        if ANDROID_ORIGIN not in origins and '*' not in origins:
            origins.append(ANDROID_ORIGIN)
        exposed = rule.setdefault('exposeHeaders', [])
        if 'etag' not in [h.lower() for h in exposed]:
            exposed.append('ETag')
        return result
    result['rules'].append({'allowed': {'origins': [ANDROID_ORIGIN], 'methods': ['PUT'], 'headers': ['Content-Type']}, 'exposeHeaders': ['ETag'], 'maxAgeSeconds': 3600})
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--deploy', action='store_true')
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    try:
        spec = importlib.util.spec_from_file_location('config', Path(__file__).with_name('configure-preview.py'))
        config = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(config)
        values = config.source_values()
        path = f"/accounts/{values['ACCOUNT_ID']}/r2/buckets/prime-media-preview/cors"
        before = config.api('GET', path, values['API_TOKEN'])
        after = upload_policy(before)
        if args.deploy:
            if not args.backup_dir:
                raise RuntimeError('External backup directory required.')
            args.backup_dir.mkdir(parents=True, exist_ok=True)
            # Preserve the first policy snapshot across safe retries.
            backup = args.backup_dir / 'cors-before-deploy.json'
            if not backup.exists():
                backup.write_text(json.dumps(before, indent=2) + '\n')
            if before != after:
                config.api('PUT', path, values['API_TOKEN'], after)
            actual = config.api('GET', path, values['API_TOKEN'])
            if actual != after:
                raise RuntimeError('Bucket CORS readback differs from the planned policy.')
            (args.backup_dir / 'cors-after.json').write_text(json.dumps(actual, indent=2) + '\n')
            print('Android upload CORS verified; existing origins and rules retained.')
        else:
            print('Android upload CORS ' + ('needs repair.' if before != after else 'is current.') + ' No changes made.')
    except Exception as error:
        print('Bucket CORS update stopped:', type(error).__name__)
        raise SystemExit(1)
