"""Puts files back into their folders when the project was uploaded flat (e.g. from a phone).

Also tolerates phone-style duplicate names ("name (1).js", "name(2).css": the newest copy wins) and any stray
.js / .css file in the repo root (moved to static/js or static/css).
"""
import filecmp
import os
import re
import shutil
import sys

MANIFEST = {
 "advanced-workspace.js": "static/js/advanced-workspace.js",
 "smart-collections.js": "static/js/smart-collections.js",
 "batch-scheduler.js": "static/js/batch-scheduler.js",
 "virtual-list.js": "static/js/virtual-list.js",
 "dedupe.js": "static/js/dedupe.js",
 "workspace-tools.js": "static/js/workspace-tools.js",
 "advanced-menu.js": "static/js/advanced-menu.js",
 "screenshot-hint.js": "static/js/screenshot-hint.js",
 "captions.js": "static/js/captions.js",
 "v660-release.css": "static/css/v660-release.css",
 "v800-redesign.css": "static/css/v800-redesign.css",
 "v900-professional.css": "static/css/v900-professional.css",
 "poppins-latin-400-normal.woff2": "static/fonts/poppins/poppins-latin-400-normal.woff2",
 "poppins-latin-500-normal.woff2": "static/fonts/poppins/poppins-latin-500-normal.woff2",
 "poppins-latin-600-normal.woff2": "static/fonts/poppins/poppins-latin-600-normal.woff2",
 "poppins-latin-700-normal.woff2": "static/fonts/poppins/poppins-latin-700-normal.woff2",
 "poppins-latin-800-normal.woff2": "static/fonts/poppins/poppins-latin-800-normal.woff2",
 "poppins-LICENSE.txt": "static/fonts/poppins/LICENSE.txt",
 "collection-controls.js": "static/js/collection-controls.js",
 "queue-recovery.js": "static/js/queue-recovery.js",
 "polish.js": "static/js/polish.js",
 "adaptive-layout.css": "static/css/adaptive-layout.css",
 "adaptive-layout.js": "static/js/adaptive-layout.js",
 "homepage-frost.css": "static/css/homepage-frost.css",
 "sidebar-frost.css": "static/css/sidebar-frost.css",
 "active-transfer.css": "static/css/active-transfer.css",
 "download-progress.js": "static/js/download-progress.js",
 "download-progress.css": "static/css/download-progress.css",
 "connectors.html": "templates/pages/connectors.html",
 "connectors.css": "static/css/connectors.css",
 "_drive_logo.svg": "templates/_drive_logo.svg",
 "quality-glass.css": "static/css/quality-glass.css",
 "preview-glass.css": "static/css/preview-glass.css",
 "stability-523.css": "static/css/stability-523.css",
 "reliability.js": "static/js/reliability.js",
 "unified-glass.css": "static/css/unified-glass.css",
 "platforms-glass.css": "static/css/platforms-glass.css",
 "intellectual-property.html": "templates/pages/intellectual-property.html",
 "community-guidelines.html": "templates/pages/community-guidelines.html",
 "community-guidelines.css": "static/css/community-guidelines.css",
 "studio-polish.css": "static/css/studio-polish.css",
 "_workspace_guide.html": "templates/_workspace_guide.html",
 "menu-guide.css": "static/css/menu-guide.css",
 "workspace-design.css": "static/css/workspace-design.css",
 "safe_fetch.py": "app/safe_fetch.py",
 "inline-preview.js": "static/js/inline-preview.js",
 "creator-card.js": "static/js/creator-card.js",
 "docs-polish.css": "static/css/docs-polish.css",
 "docs.js": "static/js/docs.js",
 "header-polish.css": "static/css/header-polish.css",
 "quality-label.js": "static/js/quality-label.js",
 "result-polish.css": "static/css/result-polish.css",
 "file-drop.js": "static/js/file-drop.js",
 "settings-polish.css": "static/css/settings-polish.css",
 "tools-polish.css": "static/css/tools-polish.css",
 "homepage-polish.css": "static/css/homepage-polish.css",
 "readability.css": "static/css/readability.css",
 "_information_nav.html": "templates/_information_nav.html",
 "appearance-data.js": "static/js/appearance-data.js",
 "appearance.css": "static/css/appearance.css",
 "native_photos.py": "app/native_photos.py",
 "_release_menu.html": "templates/_release_menu.html",
 "_creator_rights.html": "templates/_creator_rights.html",
 "transitions.js": "static/js/transitions.js",
 "glass-511.css": "static/css/glass-511.css",
 "transparency.html": "templates/pages/transparency.html",
 "v5.css": "static/css/v5.css",
 "privacy.js": "static/js/privacy.js",
 "monitor.py": "app/monitor.py",
 "comments.py": "app/comments.py",
 "comment_analytics.py": "app/comment_analytics.py",
 "main.py": "app/main.py",
 "pages.py": "app/pages.py",
 "jobs.py": "app/jobs.py",
 "titan_resources.py": "app/titan_resources.py",
 "titan_journal.py": "app/titan_journal.py",
 "config.py": "app/config.py",
 "__init__.py": "app/__init__.py",
 "gallery.py": "app/gallery.py",
 "ratelimit.py": "app/ratelimit.py",
 "admin.py": "app/admin.py",
 "media.py": "app/media.py",
 "ytdl.py": "app/ytdl.py",
 "security.py": "app/security.py",
 "tools.py": "app/tools.py",
 "extras.py": "app/extras.py",
 "detect.py": "app/detect.py",
 "utils.py": "app/utils.py",
 "sw.js": "static/sw.js",
 "manifest.webmanifest": "static/manifest.webmanifest",
 "maskable-512.png": "static/icons/maskable-512.png",
 "og-image.png": "static/icons/og-image.png",
 "favicon.svg": "static/icons/favicon.svg",
 "icon-192.png": "static/icons/icon-192.png",
 "icon-512.png": "static/icons/icon-512.png",
 "hind-bengali-400.woff2": "static/fonts/hind-bengali-400.woff2",
 "inter-latin-400-800.woff2": "static/fonts/inter-latin-400-800.woff2",
 "outfit-latin-wght-normal.woff2": "static/fonts/outfit-latin-wght-normal.woff2",
 "hind-bengali-600.woff2": "static/fonts/hind-bengali-600.woff2",
 "style.css": "static/css/style.css",
 "i18n.js": "static/js/i18n.js",
 "zip.js": "static/js/zip.js",
 "core.js": "static/js/core.js",
 "page.js": "static/js/page.js",
 "app.js": "static/js/app.js",
 "tools.js": "static/js/tools.js",
 "boot.js": "static/js/boot.js",
 "icons.js": "static/js/icons.js",
 "i18n-v2.js": "static/js/i18n-v2.js",
 "admin.js": "static/js/admin.js",
 "exif.js": "static/js/exif.js",
 "start.sh": "scripts/start.sh",
 "make_og_image.py": "scripts/make_og_image.py",
 "admin.html": "templates/admin.html",
 "offline.html": "templates/offline.html",
 "404.html": "templates/404.html",
 "index.html": "templates/index.html",
 "tools.html": "templates/tools.html",
 "base.html": "templates/base.html",
 "_nav.html": "templates/_nav.html",
 "_macros.html": "templates/_macros.html",
 "_footer.html": "templates/_footer.html",
 "faq.html": "templates/pages/faq.html",
 "extension.html": "templates/pages/extension.html",
 "about.html": "templates/pages/about.html",
 "contact.html": "templates/pages/contact.html",
 "feedback.html": "templates/pages/feedback.html",
 "i18n-langs.js": "static/js/i18n-langs.js",
 "liquid.js": "static/js/liquid.js",
 "feedback.js": "static/js/feedback.js",
 "feedback.py": "app/feedback.py",
 "platforms.html": "templates/pages/platforms.html",
 "dmca.html": "templates/pages/dmca.html",
 "how-to-use.html": "templates/pages/how-to-use.html",
 "privacy.html": "templates/pages/privacy.html",
 "terms.html": "templates/pages/terms.html",
 "api-docs.html": "templates/pages/api-docs.html",
 "keepalive.py": "app/keepalive.py",
 "dashboard-addon.css": "static/css/dashboard-addon.css",
 "mediagrab-ux-upgrade.css": "static/css/mediagrab-ux-upgrade.css",
 "dashboard-addon.js": "static/js/dashboard-addon.js",
 "mediagrab-ux-upgrade.js": "static/js/mediagrab-ux-upgrade.js",
 "botguard.py": "app/botguard.py",
 "botguard.js": "static/js/botguard.js",
 "account.py": "app/account.py",
 "account-card.css": "static/css/account-card.css",
 "landing.html": "static/landing/index.html",
 "landing.js": "static/landing/landing.js",
 "landing.css": "static/landing/landing.css",
 "comments.html": "templates/comments.html",
 "comments.js": "static/js/comments.js",
 "comments-i18n.js": "static/js/comments-i18n.js",
 # How-to-download video tutorials (content-driven; replace media without touching code)
 "tutorials.json": "content/tutorials.json",
 "_tutorials.html": "templates/_tutorials.html",
 "tutorials.css": "static/css/tutorials.css",
 "tutorials.js": "static/js/tutorials.js",
 "facebook-tutorial.svg": "static/img/tutorials/facebook-tutorial.svg",
 "instagram-tutorial.svg": "static/img/tutorials/instagram-tutorial.svg",
 "tiktok-tutorial.svg": "static/img/tutorials/tiktok-tutorial.svg",
 "twitter-tutorial.svg": "static/img/tutorials/twitter-tutorial.svg",
 "youtube-tutorial.svg": "static/img/tutorials/youtube-tutorial.svg",
 "intro-tutorial.svg": "static/img/tutorials/intro-tutorial.svg",
 "TUTORIALS-VIDEO-README.md": "static/video/tutorials/README.md"
}

OPTIONAL_ASSETS = ["static/js/mediagrab-ux-upgrade.js", "static/js/dashboard-addon.js",
                   "static/css/mediagrab-ux-upgrade.css", "static/css/dashboard-addon.css"]
NUMBERED = re.compile(r"^(?P<stem>.+?)\s*\((?P<n>\d+)\)(?P<ext>\.[^.]+)$")

# 1) "name (1).js" -> "name.js" (highest number wins over an older copy)
#
# This must never destroy a *tracked* file. A stray "index (1).html" in the repo used to silently replace
# templates/index.html, so a clean checkout of main rendered the previous release's home page — tests passed
# against the old markup and the deploy shipped stale copy. Now: if the base name is part of the project
# (in MANIFEST, or already on disk), the duplicate is deleted and the real file is left alone. Only a
# numbered file with no base at all is renamed into place.
copies = {}
for f in os.listdir("."):
    m = NUMBERED.match(f)
    if m and os.path.isfile(f):
        copies.setdefault(m["stem"] + m["ext"], []).append((int(m["n"]), f))
for base, items in copies.items():
    items.sort()
    keep = base if os.path.isfile(base) else None
    if keep is None and (base in MANIFEST or base.endswith((".js", ".css"))):
        keep = items[-1][1]
        os.replace(keep, base)
        print(f"[unflatten] renamed {items[-1][1]!r} -> {base!r}")
    elif keep and (base in MANIFEST or base.endswith((".js", ".css"))):
        print(f"[unflatten] ignored {items[-1][1]!r} — {base!r} already exists")
    if not keep:
        continue
    for _, extra in items:
        if extra != keep and extra != base and os.path.exists(extra):
            os.remove(extra)

# 2) known files into their folders. A file uploaded flat in the repo root is the newest copy, so it WINS
#    over an older copy that already sits in its folder (and the log says so).
moved = 0
for name, dest in MANIFEST.items():
    if not os.path.isfile(name):
        continue
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    if os.path.isfile(dest):
        if filecmp.cmp(name, dest, shallow=False):
            os.remove(name)  # identical, nothing to do
            continue
        print(f"[unflatten] root {name!r} replaces the older {dest!r}")
    shutil.move(name, dest)
    moved += 1

# 3) unknown .js / .css files in the root are front-end assets
for f in sorted(os.listdir(".")):
    if os.path.isfile(f) and f.endswith((".js", ".css")):
        dest = ("static/js/" if f.endswith(".js") else "static/css/") + f
        if not os.path.isfile(dest):
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            shutil.move(f, dest)
            moved += 1
            print(f"[unflatten] extra asset -> {dest}")
# 2b) tutorial media uploaded flat: "<name>-tutorial.mp4" → static/video/tutorials/, and
#     "<name>-tutorial.svg|png|jpg|jpeg|webp|avif" → static/img/tutorials/. Same newest-copy-wins rule,
#     so a re-uploaded walkthrough replaces the old one without editing a single line of code.
TUTORIAL_MEDIA = {
    ".mp4": "static/video/tutorials/", ".webm": "static/video/tutorials/", ".m4v": "static/video/tutorials/",
    ".ogv": "static/video/tutorials/", ".ogg": "static/video/tutorials/", ".mov": "static/video/tutorials/",
    ".vtt": "static/video/tutorials/", ".svg": "static/img/tutorials/", ".png": "static/img/tutorials/",
    ".jpg": "static/img/tutorials/", ".jpeg": "static/img/tutorials/", ".webp": "static/img/tutorials/",
    ".avif": "static/img/tutorials/",
}
for f in sorted(os.listdir(".")):
    stem, ext = os.path.splitext(f)
    if not os.path.isfile(f) or ext.lower() not in TUTORIAL_MEDIA or not stem.lower().endswith("-tutorial"):
        continue
    dest = TUTORIAL_MEDIA[ext.lower()] + f
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.isfile(dest):
        if filecmp.cmp(f, dest, shallow=False):
            os.remove(f)
            continue
        print(f"[unflatten] root {f!r} replaces the older {dest!r}")
    shutil.move(f, dest)
    moved += 1
    print(f"[unflatten] tutorial asset -> {dest}")

print(f"[unflatten] moved {moved} files into folders")

for a in OPTIONAL_ASSETS:
    print(f"[unflatten] {'ok     ' if os.path.isfile(a) else 'MISSING'} {a}")

required = ["app/main.py", "templates/base.html", "templates/index.html",
            "static/js/app.js", "static/js/core.js", "static/css/style.css", "scripts/start.sh",
            "templates/_tutorials.html", "static/css/tutorials.css", "static/js/tutorials.js"]
missing = [f for f in required if not os.path.isfile(f)]
if missing:
    print("ERROR - missing from the repository: " + " ".join(missing))
    sys.exit(1)
