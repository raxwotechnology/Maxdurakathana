'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminAIAnalyzer from '../../../views/admin/AdminAIAnalyzer';

export default function AdminAIAnalyzerRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="reports">
      <AdminAIAnalyzer />
    </ProtectedRoute>
  );
}
