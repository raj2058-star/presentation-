// Text generation with llama.cpp. No Android code, so it can also be run and tested on a computer.
#pragma once
#include <atomic>
#include <functional>
#include <memory>
#include <string>
#include <vector>
#include "llama.h"

class Engine {
public:
    ~Engine() { unload(); }

    // Returns an empty text, or what went wrong.
    std::string load(const std::string &path, int context, int threads) {
        unload();
        stopping = false;
        auto mp = llama_model_default_params();
        mp.n_gpu_layers = 0;
        mp.load_mode = LLAMA_LOAD_MODE_MMAP;  // the phone can drop unused parts of the model from memory
        mp.lazy_mode = LLAMA_LAZY_MODE_ON;    // large lookup tables stay on storage until a row is needed
        mp.load_mtp = false;
        mp.progress_callback_user_data = this;
        mp.progress_callback = [](float, void *self) { return !static_cast<Engine *>(self)->stopping.load(); };
        model = llama_model_load_from_file(path.c_str(), mp);
        if (!model) return stopping ? "stopped" : "This model file could not be opened.";
        auto cp = llama_context_default_params();
        cp.n_ctx = context;
        cp.n_batch = cp.n_ubatch = 256;
        cp.n_threads = cp.n_threads_batch = threads;
        cp.abort_callback_data = this;
        cp.abort_callback = [](void *self) { return static_cast<Engine *>(self)->stopping.load(); };
        ctx = llama_init_from_model(model, cp);
        if (!ctx) { unload(); return "There is not enough free memory for this model."; }
        batch = llama_batch_ext_init(ctx);
        return "";
    }

    void unload() {
        if (batch) llama_batch_ext_free(batch);
        if (ctx) llama_free(ctx);
        if (model) llama_model_free(model);
        batch = nullptr; ctx = nullptr; model = nullptr; seen.clear();
    }

    bool ready() const { return ctx != nullptr; }
    void stop() { stopping = true; }
    std::string meta(const char *key) const {
        char out[256] = {0};
        return model && llama_model_meta_val_str(model, key, out, sizeof out) > 0 ? out : "";
    }

    // Streams whole UTF-8 characters to "say". Returns an empty text, or what went wrong.
    std::string generate(const std::string &prompt, const std::string &grammar, int limit, float temp,
                         const std::function<bool(const std::string &)> &say) {
        if (!ctx) return "No model is open.";
        stopping = false;
        const auto *vocab = llama_model_get_vocab(model);
        int n = -llama_tokenize(vocab, prompt.c_str(), (int) prompt.size(), nullptr, 0, true, true);
        if (n <= 0) return "The question could not be read.";
        std::vector<llama_token> tokens(n);
        llama_tokenize(vocab, prompt.c_str(), (int) prompt.size(), tokens.data(), n, true, true);
        const int room = (int) llama_n_ctx(ctx);
        if (n + 16 > room) return "too long";
        if (limit > room - n) limit = room - n;

        // The start of the prompt is the same every time, so what the model has already read is kept.
        size_t same = 0;
        while (same < seen.size() && same + 1 < tokens.size() && seen[same] == tokens[same]) same++;
        auto *memory = llama_get_memory(ctx);
        if (!llama_memory_seq_rm(memory, 0, (llama_pos) same, -1)) { llama_memory_clear(memory, true); same = 0; }
        seen.resize(same);

        for (size_t i = same; i < tokens.size();) {
            const size_t end = std::min(tokens.size(), i + llama_n_batch(ctx));
            if (!feed(tokens, i, end, end == tokens.size())) return stopping ? "" : "The model stopped unexpectedly.";
            i = end;
        }

        std::unique_ptr<llama_sampler, void (*)(llama_sampler *)> pick(
            llama_sampler_chain_init(llama_sampler_chain_default_params()), llama_sampler_free);
        if (!grammar.empty()) {
            auto *g = llama_sampler_init_grammar(vocab, grammar.c_str(), "root");
            if (!g) return "The answer format is not valid.";
            llama_sampler_chain_add(pick.get(), g);
        }
        if (temp > 0) {
            llama_sampler_chain_add(pick.get(), llama_sampler_init_top_k(40));
            llama_sampler_chain_add(pick.get(), llama_sampler_init_top_p(0.9f, 1));
            llama_sampler_chain_add(pick.get(), llama_sampler_init_temp(temp));
            llama_sampler_chain_add(pick.get(), llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
        } else {
            llama_sampler_chain_add(pick.get(), llama_sampler_init_greedy());
        }

        std::string held;
        for (int i = 0; i < limit && !stopping; i++) {
            const llama_token id = llama_sampler_sample(pick.get(), ctx, -1);
            if (llama_vocab_is_eog(vocab, id)) break;
            char piece[256];
            const int len = llama_token_to_piece(vocab, id, piece, sizeof piece, 0, false);
            if (len > 0) held.append(piece, len);
            const size_t whole = complete(held);
            if (whole) {
                if (!say(held.substr(0, whole))) break;
                held.erase(0, whole);
            }
            tokens.push_back(id);
            if (!feed(tokens, tokens.size() - 1, tokens.size(), true)) break;
        }
        return "";
    }

private:
    llama_model *model = nullptr;
    llama_context *ctx = nullptr;
    llama_batch_ext *batch = nullptr;
    std::vector<llama_token> seen;
    std::atomic<bool> stopping{false};

    bool feed(const std::vector<llama_token> &tokens, size_t from, size_t to, bool last) {
        llama_batch_ext_clear(batch);
        for (size_t i = from; i < to; i++) {
            const int at = llama_batch_ext_add_token(batch, 0, tokens[i]);
            if (at < 0) return false;
            const llama_pos pos = (llama_pos) i;
            llama_batch_ext_set_pos(batch, at, &pos);
            llama_batch_ext_set_output_logits(batch, at, last && i + 1 == to);
        }
        if (llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, batch) != 0) {
            llama_memory_clear(llama_get_memory(ctx), true);  // what was kept is no longer certain
            seen.clear();
            return false;
        }
        seen.insert(seen.end(), tokens.begin() + from, tokens.begin() + to);
        return true;
    }

    // How many bytes at the start are whole characters. Korean and Nepali letters can be split between two tokens.
    static size_t complete(const std::string &s) {
        size_t i = s.size(), back = 0;
        while (i > 0 && back < 4 && (static_cast<unsigned char>(s[i - 1]) & 0xC0) == 0x80) { i--; back++; }
        if (i == 0) return s.size();
        const auto lead = static_cast<unsigned char>(s[i - 1]);
        const size_t need = lead >= 0xF0 ? 3 : lead >= 0xE0 ? 2 : lead >= 0xC0 ? 1 : 0;
        return back >= need ? s.size() : i - 1;
    }
};
