"""Offline regression tests for API framing, response headers and limiter bounds."""
import asyncio
from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI, Request
from fastapi.responses import Response
from fastapi.testclient import TestClient
from starlette.requests import Request as RawRequest

from app import ratelimit, security


def invoke(headers=(), chunks=(b'{}',), path='/api/echo', method='POST'):
    async def run():
        events = [{'type': 'http.request', 'body': chunk, 'more_body': i < len(chunks)-1}
                  for i, chunk in enumerate(chunks)]
        async def receive():
            return events.pop(0) if events else {'type': 'http.disconnect'}
        request = RawRequest({'type':'http','method':method,'path':path,'raw_path':path.encode(),
                              'scheme':'https','query_string':b'','headers':list(headers),
                              'server':('app.test',443),'client':('test',1)}, receive)
        async def downstream(req):
            return Response(await req.body(), media_type='application/json')
        return await security.security_middleware(request, downstream)
    return asyncio.run(run())


def test_actual_bytes_enforced_with_missing_or_understated_length(monkeypatch):
    monkeypatch.setattr(security.settings, 'max_json_body_kb', 1)
    for headers in [(), ((b'content-length',b'2'),)]:
        response = invoke(headers, (b'a'*700, b'b'*400))
        assert response.status_code == 413
        assert response.headers['cache-control'] == 'no-store'
        assert response.headers['x-content-type-options'] == 'nosniff'
        assert 'Strict-Transport-Security' in response.headers


def test_framing_is_validated_without_int_conversion_crashes():
    for headers, status in [
        (((b'content-length',b'2'),(b'content-length',b'2')),400),
        (((b'content-length',b'2'),(b'transfer-encoding',b'chunked')),400),
        (((b'content-length',b'9'*5000),),413),
        (((b'content-length',b'-1'),),413),
        (((b'transfer-encoding',b'chunked'),),411),
    ]:
        assert invoke(headers).status_code == status


def test_exact_limit_replayed_to_real_downstream(monkeypatch):
    monkeypatch.setattr(security.settings, 'max_json_body_kb', 1)
    app = FastAPI()
    app.middleware('http')(security.security_middleware)
    @app.post('/api/echo')
    async def echo(request: Request):
        return Response(await request.body())
    with TestClient(app) as client:
        assert client.post('/api/echo',content=b'a'*1024).content == b'a'*1024
        assert client.post('/api/echo',content=b'a'*1025).status_code == 413


def test_rejection_head_has_no_body():
    # secure_response also protects early middleware failures.
    request = RawRequest({'type':'http','method':'HEAD','path':'/api/echo','scheme':'http',
                          'query_string':b'','headers':[]})
    response = security.secure_response(request, Response('error',status_code=403))
    assert response.body == b'' and response.status_code == 403
    assert response.headers['cache-control'] == 'no-store'


def test_limiter_capacity_does_not_evict_active_clients(monkeypatch):
    now = [100.0]
    monkeypatch.setattr(ratelimit.time, 'monotonic', lambda:now[0])
    limiter = ratelimit.RateLimiter(max_keys=2)
    assert limiter.hit('a',1,10)==0
    assert limiter.hit('b',1,10)==0
    assert limiter.hit('c',1,10)>0 and limiter.tracked()==2
    assert limiter.hit('a',1,10)>0
    now[0] = 111
    assert limiter.hit('c',1,10)==0 and limiter.tracked()==1


def test_prune_keeps_live_long_windows(monkeypatch):
    now=[0.0]
    monkeypatch.setattr(ratelimit.time,'monotonic',lambda:now[0])
    limiter=ratelimit.RateLimiter()
    limiter.hit('long',1,3600)
    now[0]=600
    limiter.prune()
    assert limiter.hit('long',1,3600)>0


def test_limiter_concurrent_limit_and_disabled_keys():
    limiter=ratelimit.RateLimiter()
    with ThreadPoolExecutor(max_workers=10) as pool:
        results=list(pool.map(lambda _:limiter.hit('shared',10),range(100)))
    assert results.count(0)==10
    assert limiter.hit('disabled',0)==0 and limiter.tracked()==1


def test_static_cache_requires_real_nonempty_version_parameter():
    for query, cache in [(b'preview=1', 'no-cache'), (b'v=', 'no-cache'),
                         (b'v=release1', 'public, max-age=604800, stale-while-revalidate=86400')]:
        request = RawRequest({'type':'http','method':'GET','path':'/static/js/app.js','scheme':'http',
                              'query_string':query,'headers':[]})
        response = security.secure_response(request, Response('asset'))
        assert response.headers['cache-control'] == cache


def test_disconnect_does_not_reach_downstream():
    async def run():
        async def receive():
            return {'type':'http.disconnect'}
        request = RawRequest({'type':'http','method':'POST','path':'/api/echo','scheme':'http',
                              'query_string':b'','headers':[]},receive)
        async def downstream(_):
            raise AssertionError('Disconnected request reached handler')
        response = await security.security_middleware(request,downstream)
        assert response.status_code == 400
    asyncio.run(run())
