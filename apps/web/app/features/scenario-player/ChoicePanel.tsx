import { motion } from 'framer-motion';
import type { DecisionChoice } from '@pokedojo/types';

interface ChoicePanelProps {
  question: string;
  contextNarrative: string;
  choices: DecisionChoice[];
  onSelect: (choice: DecisionChoice) => void;
  disabled?: boolean;
}

export function ChoicePanel({ question, contextNarrative, choices, onSelect, disabled }: ChoicePanelProps) {
  return (
    <motion.div
      initial={{ y: 20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      className="w-full max-w-4xl mx-auto mt-6"
    >
      <div className="bg-surface-100 rounded-xl p-6 border border-border/50">
        <p className="text-content-secondary text-sm mb-2">{contextNarrative}</p>
        <h3 className="text-lg font-semibold text-content-primary mb-4">{question}</h3>
        <div className="flex flex-wrap gap-3">
          {choices.map(choice => (
            <motion.button
              key={choice.id}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onSelect(choice)}
              disabled={disabled}
              className="px-4 py-3 rounded-lg bg-brand/10 hover:bg-brand/20 border border-brand/30 text-content-primary text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {choice.choiceText}
            </motion.button>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
