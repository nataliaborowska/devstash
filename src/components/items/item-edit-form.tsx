"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, FolderOpen, X } from "lucide-react";
import { toast } from "sonner";
import { updateItem } from "@/actions/items";
import { CollectionSelect } from "@/components/collections/collection-select";
import { DetailSection, ItemDatesSection } from "@/components/items/item-detail-sections";
import type { ItemDetailData } from "@/components/items/item-drawer";
import { CodeEditor } from "@/components/shared/code-editor";
import { LanguageSelect } from "@/components/shared/language-select";
import { MarkdownEditor } from "@/components/shared/markdown-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CODE_ITEM_TYPES,
  getFallbackCodeLanguage,
  getNoLanguageLabel,
  toLanguageOptionValue,
} from "@/lib/code-language";
import {
  CONTENT_ITEM_TYPES as CONTENT_TYPES,
  LANGUAGE_ITEM_TYPES as LANGUAGE_TYPES,
  URL_ITEM_TYPES as URL_TYPES,
} from "@/lib/validations/items";

// 44px touch targets on mobile, compact from sm up.
const ACTION_BUTTON = "h-11 px-4 sm:h-7 sm:px-2.5";

interface ItemEditFormProps {
  item: ItemDetailData;
  onCancel: () => void;
  onSaved: (item: ItemDetailData) => void;
}

export function ItemEditForm({ item, onCancel, onSaved }: ItemEditFormProps) {
  const router = useRouter();
  const [isSaving, startSaving] = useTransition();
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? "");
  const [content, setContent] = useState(item.content ?? "");
  const [language, setLanguage] = useState(toLanguageOptionValue(item.language));
  const [url, setUrl] = useState(item.url ?? "");
  const [tags, setTags] = useState(item.tags.join(", "));
  const [collectionIds, setCollectionIds] = useState(item.collections.map((c) => c.id));

  const typeName = item.type.name;
  const showContent = CONTENT_TYPES.includes(typeName);
  const showLanguage = LANGUAGE_TYPES.includes(typeName);
  const showUrl = URL_TYPES.includes(typeName);
  const isCode = CODE_ITEM_TYPES.includes(typeName);

  function handleSave() {
    startSaving(async () => {
      // Type-specific fields are left undefined when hidden so the server doesn't touch them.
      const result = await updateItem(item.id, {
        title,
        description,
        content: showContent ? content : undefined,
        language: showLanguage ? language : undefined,
        url: showUrl ? url : undefined,
        collectionIds,
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      });

      if (!result.success) {
        toast.error(result.error);
        return;
      }

      toast.success("Item saved");
      onSaved({
        ...result.data,
        createdAt: result.data.createdAt.toISOString(),
        updatedAt: result.data.updatedAt.toISOString(),
        lastUsedAt: result.data.lastUsedAt?.toISOString() ?? null,
      });
      router.refresh();
    });
  }

  return (
    <>
      {/* Action bar */}
      <div className="flex items-center justify-end gap-2 border-y border-border px-2 py-1 sm:px-4 sm:py-2">
        <Button variant="ghost" size="sm" className={ACTION_BUTTON} onClick={onCancel} disabled={isSaving}>
          <X />
          Cancel
        </Button>
        <Button
          size="sm"
          className={ACTION_BUTTON}
          onClick={handleSave}
          disabled={isSaving || title.trim() === ""}
        >
          <Check />
          {isSaving ? "Saving..." : "Save"}
        </Button>
      </div>

      {/* Body */}
      <div className="scrollbar-thin flex-1 overflow-y-auto p-5 space-y-6">
        <DetailSection label="Title" htmlFor="item-title">
          <Input
            id="item-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={title.trim() === ""}
            required
          />
        </DetailSection>

        <DetailSection label="Description" htmlFor="item-description">
          <Textarea
            id="item-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description"
          />
        </DetailSection>

        {showLanguage && (
          <DetailSection label="Language" htmlFor="item-language">
            <LanguageSelect
              id="item-language"
              value={language}
              onChange={setLanguage}
              noneLabel={getNoLanguageLabel(typeName)}
            />
          </DetailSection>
        )}

        {showContent && (
          <DetailSection label="Content" htmlFor={isCode ? undefined : "item-content"}>
            {isCode ? (
              <CodeEditor
                value={content}
                onChange={setContent}
                language={language}
                fallbackLanguage={getFallbackCodeLanguage(typeName)}
                ariaLabel="Content"
              />
            ) : (
              <MarkdownEditor id="item-content" value={content} onChange={setContent} />
            )}
          </DetailSection>
        )}

        {showUrl && (
          <DetailSection label="URL" htmlFor="item-url">
            <Input
              id="item-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
            />
          </DetailSection>
        )}

        <DetailSection label="Tags" htmlFor="item-tags">
          <Input
            id="item-tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="react, hooks, auth"
          />
          <p className="text-xs text-muted-foreground">Separate tags with commas</p>
        </DetailSection>

        <DetailSection icon={FolderOpen} label="Collections" htmlFor="item-collections">
          <CollectionSelect
            id="item-collections"
            value={collectionIds}
            onChange={setCollectionIds}
            disabled={isSaving}
          />
        </DetailSection>

        <ItemDatesSection item={item} />
      </div>
    </>
  );
}
