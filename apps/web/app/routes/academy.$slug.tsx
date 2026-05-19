import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, Link } from "@remix-run/react";
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const { slug } = params;
  const filePath = path.join(process.cwd(), "app/content/academy", `${slug}.md`);

  if (!fs.existsSync(filePath)) {
    throw new Response("Page not found", { status: 404 });
  }

  const fileContent = fs.readFileSync(filePath, "utf8");
  const { data, content } = matter(fileContent);

  return json({
    title: data.title || slug,
    content,
    frontmatter: data,
  });
};

export default function AcademyPage() {
  const { title, content } = useLoaderData<typeof loader>();

  return (
    <div className="container mx-auto max-w-4xl p-8">
      <div className="mb-12">
        <Link
          to="/academy"
          className="text-dojo-gold hover:underline flex items-center gap-2 mb-8 group w-fit"
        >
          <span className="transition-transform group-hover:-translate-x-1">←</span> 
          Back to Academy
        </Link>
        <h1 className="text-5xl font-extrabold tracking-tight">{title}</h1>
        <div className="h-1 w-20 bg-dojo-gold mt-6 rounded-full"></div>
      </div>

      <div className="prose prose-invert prose-dojo max-w-none 
        prose-headings:font-bold prose-headings:tracking-tight 
        prose-h2:text-3xl prose-h2:border-b prose-h2:border-white/10 prose-h2:pb-2 prose-h2:mt-12
        prose-h3:text-2xl prose-h3:mt-8
        prose-p:text-gray-300 prose-p:leading-relaxed
        prose-a:text-dojo-gold prose-a:no-underline hover:prose-a:underline
        prose-strong:text-white prose-strong:font-bold
        prose-img:rounded-xl prose-img:shadow-lg prose-img:mx-auto
        prose-li:text-gray-300
        prose-hr:border-white/10">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>
          {content}
        </ReactMarkdown>
      </div>
      
      <div className="mt-20 pt-8 border-t border-white/10 flex justify-between items-center text-gray-500 text-sm">
        <p>Source: JustinBasil.com</p>
        <Link to="/academy" className="hover:text-dojo-gold transition-colors">
          Return to Academy Index
        </Link>
      </div>
    </div>
  );
}
