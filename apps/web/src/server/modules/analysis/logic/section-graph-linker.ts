type DocumentSection = {
  content: string;
  endLine?: number;
  graphNodeIds: string[];
  id: string;
  startLine?: number;
  title: string;
};

type DocumentWithSections = {
  sections: DocumentSection[];
  type: string;
  version: string;
};

// Only heading-time fields are declared; `content`/`endLine` arrive at push time so no cast is needed
type OpenSection = Pick<DocumentSection, "graphNodeIds" | "id" | "startLine" | "title">;

type GraphNode = {
  id: string;
  label?: string;
  name?: string;
};

type DependencyGraph = {
  nodes: GraphNode[];
};

const HEADING_REGEX = /^#+\s+/;
const SPACES_REGEX = /\s+/g;
const WORD_SPLIT_REGEX = /[\s-_]+/;

// Prose ends a path with punctuation; the capture class cannot know where the path stops.
const TRAILING_PUNCTUATION_REGEX = /[.,;:!?)\]]+$/;

const MENTION_PATTERNS = [
  /(?:component|module|service|class)\s+(?:named\s+)?["']?(\w+)["']?/gi,
  /(?:file|path)\s+["']?([^\s"'>]+)["']?/gi,
  /###\s+(?:component|module):\s+(\w+)/gi,
];

class DocumentGraphLinker {
  public static linkSectionsToGraph(
    document: string,
    dependencyGraph: DependencyGraph | null | undefined,
    docType: string,
  ): DocumentSection[] {
    const sections: DocumentSection[] = [];

    const lines = document.split("\n");
    let currentSection: null | OpenSection = null;
    let contentBuffer: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;

      if (HEADING_REGEX.test(line)) {
        if (currentSection) {
          sections.push({
            ...currentSection,
            content: contentBuffer.join("\n").trim(),
            endLine: i - 1,
          });
        } else if (contentBuffer.join("").trim().length > 0) {
          sections.push({
            content: contentBuffer.join("\n").trim(),
            endLine: i - 1,
            graphNodeIds: [],
            id: DocumentGraphLinker.generateSectionId(docType, "preamble"),
            startLine: 0,
            title: "Preamble",
          });
        }

        const title = line.replace(HEADING_REGEX, "").trim();

        currentSection = {
          graphNodeIds: [],
          id: DocumentGraphLinker.generateSectionId(docType, title),
          startLine: i,
          title,
        };

        contentBuffer = [];
      } else {
        contentBuffer.push(line);
      }
    }

    if (currentSection) {
      sections.push({
        ...currentSection,
        content: contentBuffer.join("\n").trim(),
        endLine: lines.length - 1,
      });
    } else if (document.trim().length > 0) {
      sections.push({
        content: document.trim(),
        endLine: lines.length - 1,
        graphNodeIds: [],
        id: DocumentGraphLinker.generateSectionId(docType, "document"),
        startLine: 0,
        title: "Document",
      });
    }

    return sections.map((section) => ({
      ...section,
      graphNodeIds: DocumentGraphLinker.findRelatedGraphNodes(section, dependencyGraph),
    }));
  }

  private static findRelatedGraphNodes(
    section: DocumentSection,
    graph: DependencyGraph | null | undefined,
  ): string[] {
    const nodeIds: string[] = [];
    const content = section.content.toLowerCase();
    const sectionTitleLower = section.title.toLowerCase();

    const mentionedNames = new Set<string>();

    for (const pattern of MENTION_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(content)) !== null) {
        const mentioned = match[1]?.replace(TRAILING_PUNCTUATION_REGEX, "");

        if (mentioned != null && mentioned.length > 0) {
          mentionedNames.add(mentioned.toLowerCase());
        }
      }
    }

    if (graph?.nodes != null && Array.isArray(graph.nodes)) {
      for (const node of graph.nodes) {
        const nodeName = (node.label ?? node.name ?? "").toLowerCase();
        const nodeId = node.id;

        if (
          mentionedNames.has(nodeName) ||
          DocumentGraphLinker.isSimilar(nodeName, sectionTitleLower)
        ) {
          nodeIds.push(nodeId);
        }
      }
    }

    return nodeIds;
  }

  private static generateSectionId(docType: string, title: string): string {
    return `section-${docType.toLowerCase()}-${title.toLowerCase().replaceAll(SPACES_REGEX, "-")}`;
  }

  private static isSimilar(str1: string, str2: string): boolean {
    const words1 = str1.split(WORD_SPLIT_REGEX).filter((w) => w.length > 1);
    const words2 = str2.split(WORD_SPLIT_REGEX).filter((w) => w.length > 1);

    if (words1.length === 0 || words2.length === 0) {
      return false;
    }

    const set2 = new Set(words2);
    for (const word1 of words1) {
      if (set2.has(word1)) {
        return true;
      }
      for (const word2 of words2) {
        if (word1.includes(word2) || word2.includes(word1)) {
          return true;
        }
      }
    }

    return false;
  }
}

export class DocumentFormatter {
  public static withGraphLinks(
    document: string,
    graph: DependencyGraph | null | undefined,
    docType: string,
    version: string,
  ): DocumentWithSections {
    const sections = DocumentGraphLinker.linkSectionsToGraph(document, graph, docType);

    return {
      sections,
      type: docType,
      version,
    };
  }
}
