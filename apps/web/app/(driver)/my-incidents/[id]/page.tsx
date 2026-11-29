'use client';

import { useParams } from 'next/navigation';
import { IncidentDetailView } from '@/components/incidents/incident-detail';

export default function DriverIncidentDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <IncidentDetailView id={id} operator={false} />;
}
