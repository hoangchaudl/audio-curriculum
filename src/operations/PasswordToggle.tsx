import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useT } from './language';

export const PasswordToggle: React.FC<{ shown: boolean; onToggle: () => void }> = ({ shown, onToggle }) => {
  const t = useT();
  const Icon = shown ? EyeOff : Eye;
  return (
    <button type="button" onClick={onToggle} aria-label={t(shown ? 'Hide password' : 'Show password')} className="p-1 text-gray-400 hover:text-brand flex-shrink-0">
      <Icon className="w-4 h-4" aria-hidden="true" />
    </button>
  );
};
