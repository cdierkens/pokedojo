import type { DecisionChoice } from '@pokedojo/types';

import { motion } from 'framer-motion';

interface ChoicePanelProps {
  choices: DecisionChoice[];
  contextNarrative: string;
  disabled?: boolean;
  onSelect: (choice: DecisionChoice) => void;
  question: string;
}

export function ChoicePanel({ choices, contextNarrative, disabled, onSelect, question }: ChoicePanelProps) {
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-4xl mx-auto mt-6"
      initial={{ opacity: 0, y: 20 }}
    >
      <div className="bg-surface-raised rounded-xl p-6 border border-border/50">
        <p className="text-content-secondary text-sm mb-2">{contextNarrative}</p>
        <h3 className="text-lg font-semibold text-content-primary mb-4">{question}</h3>
        <div className="flex flex-wrap gap-3">
          {choices.map(choice => (
            <motion.button
              className="px-4 py-3 rounded-lg bg-brand/10 hover:bg-brand/20 border border-brand/30 text-content-primary text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={disabled}
              key={choice.id}
              onClick={() => onSelect(choice)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              {choice.choiceText}
            </motion.button>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
