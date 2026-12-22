# Included in every `location` of nginx.conf: a location that sets its own `add_header`
# does not inherit the ones of its server block.
#
# __CSP_SCRIPT_HASHES__ is replaced at build time (Dockerfile) with the hashes of the inline
# scripts in index.html. ${IRIS_CONNECT_SRC} is filled in when the container starts
# (docker/15-iris-connect-src.envsh): the Iris origin, or any origin if it is not fixed.
add_header Content-Security-Policy "default-src 'self'; script-src 'self' __CSP_SCRIPT_HASHES__; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' ${IRIS_CONNECT_SRC}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" always;
add_header X-Frame-Options "DENY" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "no-referrer" always;
