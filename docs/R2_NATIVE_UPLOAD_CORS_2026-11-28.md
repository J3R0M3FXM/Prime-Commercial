# Android R2 direct-upload CORS repair

The reported “Cloudflare rejected part 1” failure was traced to two separate origin policies. The Worker accepts the Android WebView origin `https://localhost`, so upload creation and part signing work. The bucket's direct-upload policy only allowed `https://app8830494959.tgcloud.ai` and `http://127.0.0.1:4193`. Live preflight checks reproduced native HTTP 403, web HTTP 204, and untrusted-origin HTTP 403.

The repair adds the exact Android origin to the existing PUT/Content-Type rule and retains ETag exposure, the existing origins, custom rules and cache age. A read-only-by-default maintenance command plans this repair; deployment backs up the previous policy and verifies a readback. Planning is immutable and idempotent. Initial provisioning also includes the Android origin, preventing recurrence after recovery.

Focused Sandbox checks passed for policy preservation, exact-origin additions, ETag exposure, unexpected-policy rejection, the 200 MiB client/offline boundaries, multipart retry/resume and the Worker authorization, signing, publication, range and asset contracts. The new Python regression is included in the full release gate. The previously validated 120-file web dist, Worker runtime, APK v1.4.1 and its native features are unchanged; this release only updates bucket configuration and maintenance instructions/tools.

The deployed policy must pass live preflights for Android, web and preview while continuing to reject an unrelated origin. A disposable 10 MiB multipart part is used to verify signing, PUT success and readable ETag headers, then aborted without publication. This is a service-level probe, not an on-device browser test. No messages or customer videos are created or modified.
