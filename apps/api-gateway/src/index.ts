import Fastify from 'fastify';
import proxy from '@fastify/http-proxy';

const fastify = Fastify();

// Route to Rust Engines
fastify.register(proxy, { upstream: 'http://localhost:5007', prefix: '/api/v1/search' });
fastify.register(proxy, { upstream: 'http://localhost:5004', prefix: '/api/v1/shipping' });

// Route to TS Services
fastify.register(proxy, { upstream: 'http://localhost:4001', prefix: '/api/v1/auth' });
fastify.register(proxy, { upstream: 'http://localhost:4005', prefix: '/api/v1/payments' });
fastify.register(proxy, { upstream: 'http://localhost:4006', prefix: '/api/v1/chat' });

fastify.listen({ port: 4000 }, () => {
  console.log('🚀 API Gateway Live on :4000');
});
