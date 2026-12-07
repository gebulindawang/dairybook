package main

import (
	"bytes"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/renderer/html"
	"github.com/yuin/goldmark/util"
)

var diaryMarkdown = goldmark.New(
	goldmark.WithExtensions(extension.GFM),
	goldmark.WithRendererOptions(
		html.WithHardWraps(),
		renderer.WithNodeRenderers(util.Prioritized(offlineReferenceRenderer{}, 100)),
	),
)

func (s *DiaryService) RenderDiaryMarkdown(body string) (string, error) {
	var result bytes.Buffer
	if err := diaryMarkdown.Convert([]byte(body), &result); err != nil {
		return "", err
	}
	return result.String(), nil
}

// References are rendered as labels, so a diary never opens or fetches a URL in preview.
type offlineReferenceRenderer struct{}

func (offlineReferenceRenderer) RegisterFuncs(register renderer.NodeRendererFuncRegisterer) {
	register.Register(ast.KindLink, renderOfflineReference)
	register.Register(ast.KindImage, renderOfflineReference)
	register.Register(ast.KindAutoLink, renderOfflineAutoLink)
}

func renderOfflineReference(w util.BufWriter, _ []byte, node ast.Node, entering bool) (ast.WalkStatus, error) {
	text := "</span>"
	if entering {
		text = `<span class="markdown-reference">`
		if node.Kind() == ast.KindImage {
			text += "图片 · "
		}
	}
	_, err := w.WriteString(text)
	return ast.WalkContinue, err
}

func renderOfflineAutoLink(w util.BufWriter, source []byte, node ast.Node, entering bool) (ast.WalkStatus, error) {
	if !entering {
		return ast.WalkContinue, nil
	}
	label := util.EscapeHTML(node.(*ast.AutoLink).Label(source))
	_, err := w.WriteString(`<span class="markdown-reference">` + string(label) + "</span>")
	return ast.WalkContinue, err
}
