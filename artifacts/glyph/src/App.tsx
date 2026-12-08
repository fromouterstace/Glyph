import { Router as WouterRouter } from 'wouter';
import { AppProviders } from '@/components/app-providers';
import { AppRoutes } from '@/components/app-routes';
import { basePath } from '@/lib/app-paths';

function App() {
  return (
    <WouterRouter base={basePath}>
      <AppProviders>
        <AppRoutes />
      </AppProviders>
    </WouterRouter>
  );
}

export default App;
