'use client';
import ProtectedRute from '../../components/ProtectedRoute';
import DeliveryDashboard from '../../views/delivery/DeliveryDashboard';

export default function DeliveryRoute() {
  return (
    <ProtectedRoute roles={['admin', 'manager', 'deliveryGuy']}>
      <DeliveryDashboard />
    </ProtectedRoute>
  );
}
