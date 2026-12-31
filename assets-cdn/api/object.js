import { serve } from '../lib/handler.js';

const handle = (request) => serve(request);

export { handle as GET, handle as HEAD, handle as OPTIONS };
