import { LegalView } from '@/components/legal-view';
import { TERMS } from '@/lib/legal-content';

export default function CguScreen() {
  return <LegalView doc={TERMS} />;
}
