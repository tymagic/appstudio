package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBoundary(t *testing.T) {
	api := API{origin: "https://studio.test", token: strings.Repeat("a", 32)}
	for path, status := range map[string]int{"/api/session": 200, "/api/create": 401, "/internal/claim": 403} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", path, strings.NewReader("{}"))
		r.Header.Set("Origin", api.origin)
		r.Header.Set("Content-Type", "application/json")
		api.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatal(path, w.Code)
		}
		if status == 200 && !w.Result().Cookies()[0].Secure {
			t.Fatal("insecure cookie")
		}
	}
}
