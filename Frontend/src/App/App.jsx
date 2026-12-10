import { Route, Routes } from 'react-router';

import Dashboard from '../features/chat/pages/Dashboard';

const App = () => (
  <Routes>
    <Route path="*" element={<Dashboard />} />
  </Routes>
);

export default App;
