"""Native photo metadata regressions. Fixtures are synthetic; no platform network."""
import json
from unittest.mock import patch
import httpx
import pytest
from app import native_photos as N
from app import gallery


@pytest.fixture(autouse=True)
def allow_public():
    with patch.object(N, 'is_public_http_url', return_value=True):
        yield


def test_reddit_gallery_order_and_original_sources():
    post = {'title': 'Photos', 'id': 'abc', 'gallery_data': {'items': [{'media_id': 'b'}, {'media_id': 'a'}]},
            'media_metadata': {key: {'status': 'valid', 'e': 'Image', 's': {'u': f'https://i.redd.it/{key}.jpg', 'x': 1000, 'y': 800}} for key in ['a', 'b']}}
    with patch.object(N, '_fetch', return_value=([{'data': {'children': [{'data': post}]}}], '')):
        g = N.extract('https://www.reddit.com/gallery/abc', 'reddit')
    assert [i['url'] for i in g['items']] == ['https://i.redd.it/b.jpg', 'https://i.redd.it/a.jpg']


def test_reddit_video_preview_is_not_photo():
    post = {'is_video': True, 'url': 'https://i.redd.it/poster.jpg'}
    with patch.object(N, '_fetch', return_value=([{'data': {'children': [{'data': post}]}}], '')):
        assert N.extract('https://www.reddit.com/comments/abc', 'reddit') is None


def test_direct_reddit_photo_does_not_require_api():
    with patch.object(N, '_fetch') as fetch:
        assert N.extract('https://i.redd.it/example.jpg', 'reddit')['items'][0]['type'] == 'image'
        fetch.assert_not_called()


def test_pinterest_exact_pin_not_related_or_og():
    page = '<meta property="og:image" content="https://cdn.example/preview.jpg"><script type="application/json">' + json.dumps({'pins': [{'id': '123', 'images': {'orig': {'url': 'https://i.pinimg.com/originals/photo.jpg'}}}, {'id': '456', 'images': {'orig': {'url': 'https://i.pinimg.com/related.jpg'}}}]}) + '</script>'
    with patch.object(N, '_fetch', return_value=(page, 'https://www.pinterest.com/pin/123/')):
        g = N.extract('https://pin.it/example', 'pinterest')
    assert g['items'][0]['url'] == 'https://i.pinimg.com/originals/photo.jpg'
    assert len(g['items']) == 1


def test_pinterest_video_poster_is_not_photo():
    page = '<script>' + json.dumps({'id': '123', 'videos': {'video_list': {}}, 'images': {'orig': {'url': 'https://i.pinimg.com/poster.jpg'}}}) + '</script>'
    with patch.object(N, '_fetch', return_value=(page, 'https://www.pinterest.com/pin/123/')):
        assert N.extract('https://www.pinterest.com/pin/123/', 'pinterest') is None


def test_native_success_skips_gallery_dl():
    data = {'items': [{'type': 'image', 'url': 'https://i.redd.it/example.jpg'}]}
    with patch.object(N, 'extract', return_value=data), patch.object(gallery, '_gallery_dl_post') as subprocess_path:
        assert gallery.public_post_gallery('https://www.reddit.com/gallery/abc', 'reddit')['media_type'] == 'photo'
        subprocess_path.assert_not_called()


def test_fetch_blocks_private_redirect_before_request():
    requests = []
    def handler(request):
        requests.append(str(request.url))
        return httpx.Response(302, headers={'location': 'https://www.reddit.com/comments/private'})
    real_client = httpx.Client
    with patch.object(N.httpx, 'Client', side_effect=lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw)), patch.object(N, 'is_public_http_url', side_effect=lambda url: not url.endswith('private')):
        assert N._fetch('https://redd.it/abc')[0] is None
    assert requests == ['https://redd.it/abc']


@pytest.mark.parametrize('url', [
    'https://www.reddit.com/r/oscarmoments/s/8SgUajAqLk',
    'https://www.reddit.com/r/whoathatsinteresting/s/38nVTYykfi',
])
def test_user_share_url_shapes_are_resolved(url):
    canonical = 'https://www.reddit.com/r/example/comments/abc123/title/'
    # Redirect succeeds even when canonical page itself returns 403.
    with patch.object(N, '_fetch', return_value=(None, canonical)):
        assert N.resolve_reddit_url(url) == canonical


def test_share_resolver_never_uses_external_target():
    url = 'https://www.reddit.com/r/oscarmoments/s/8SgUajAqLk'
    with patch.object(N, '_fetch', return_value=(None, 'https://example.com/comments/abc123/')):
        assert N.resolve_reddit_url(url) == url


def test_video_metadata_receives_resolved_reddit_url():
    from app import ytdl
    url = 'https://www.reddit.com/r/oscarmoments/s/8SgUajAqLk'
    target = 'https://www.reddit.com/r/oscarmoments/comments/abc123/title/'
    with patch.object(N, 'resolve_reddit_url', return_value=target), patch.object(ytdl, '_extract_info', return_value={'id': 'abc'}) as extract:
        assert ytdl.extract_info(url)['id'] == 'abc'
        extract.assert_called_once_with(target, False)


def test_http_failure_is_logged_without_response_body():
    real_client = httpx.Client
    transport = httpx.MockTransport(lambda req: httpx.Response(403, text='sensitive page content'))
    with patch.object(N.httpx, 'Client', side_effect=lambda **kw: real_client(transport=transport, **kw)), patch.object(N.monitor, 'error') as log:
        assert N._fetch('https://www.pinterest.com/pin/280630620526945089/')[0] is None
        assert log.call_args.args[2] == 'upstream_http_403'
        assert 'sensitive' not in str(log.call_args)


def test_native_fetch_uses_domain_scoped_cookies(tmp_path):
    cookies = tmp_path / 'pinterest.txt'
    cookies.write_text('# Netscape HTTP Cookie File\n.pinterest.com\tTRUE\t/\tTRUE\t2147483647\tsession_test\tfixture\n')
    seen = []
    real_client = httpx.Client
    def handler(request):
        seen.append(request.headers.get('cookie'))
        return httpx.Response(200, text='<html></html>')
    with patch('app.ytdl._cookie_source', return_value=cookies), patch.object(N.httpx, 'Client', side_effect=lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw)):
        N._fetch('https://www.pinterest.com/pin/280630620526945089/')
    assert seen == ['session_test=fixture']
