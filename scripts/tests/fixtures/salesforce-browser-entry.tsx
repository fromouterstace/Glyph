import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Router } from 'wouter';
import SequenceDetailPage from '../../../artifacts/glyph/src/pages/sequence-detail';

const client = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <Router>
      <Route path="/sequences/:id" component={SequenceDetailPage} />
    </Router>
  </QueryClientProvider>,
);
