package main

import (
	"strings"
	"testing"
)

func TestMarkdownPreviewRendersFormattingAndKeepsReferencesOffline(t *testing.T) {
	source := "# 标题\n\n- [x] 清单\n\n> 引用\n\n**强调**\n\n" +
		"[外部链接](https://example.invalid) ![风景](https://example.invalid/image.png)\n\n" +
		"<https://example.invalid/reference>\n\n" +
		"<script>throw new Error('not executable')</script>"
	preview, err := (&DiaryService{}).RenderDiaryMarkdown(source)
	if err != nil {
		t.Fatal(err)
	}
	for _, fragment := range []string{"<h1>标题</h1>", "type=\"checkbox\"", "<blockquote>", "<strong>强调</strong>",
		`class="markdown-reference">外部链接</span>`, `class="markdown-reference">图片 · 风景</span>`} {
		if !strings.Contains(preview, fragment) {
			t.Fatalf("missing fragment %q in %s", fragment, preview)
		}
	}
	for _, forbidden := range []string{"<script", "<img", "href=", "src="} {
		if strings.Contains(preview, forbidden) {
			t.Fatalf("active HTML %q in %s", forbidden, preview)
		}
	}
}
