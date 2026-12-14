'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminWebsiteAnalyzer from '../../../views/admin/AdminWebsiteAnalyzer';

export default function AdminWebsiteAnalyzerRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="reports">
      <AdminWebsiteAnalyzer />
    </ProtectedRoute>
  );
}
