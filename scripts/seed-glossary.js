import fs from 'fs';
import path from 'path';

const concepts = JSON.parse(fs.readFileSync('docs/knowledge-base/concepts.json', 'utf8'));
const outputDir = 'apps/web/app/content/glossary';

concepts.forEach((concept) => {
  const content = `---
id: ${concept.id}
name: "${concept.name}"
category: "${concept.category}"
slang: ${JSON.stringify(concept.slang)}
---

# ${concept.name}

${concept.definition}

## Developer Rule
> ${concept.developer_rule}
`;

  fs.writeFileSync(path.join(outputDir, `${concept.id}.mdx`), content);
});

console.log('Seeded glossary MDX files.');
