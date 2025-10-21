/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI } from "@google/genai";

interface Scene {
    id: number;
    prompt: string;
    image: { base64: string; mimeType: string; } | null;
}

let isLoading = false;
let generatedVideoUrl: string | null = null;
let error: string | null = null;
let apiKeySelected = false;
let scenes: Scene[] = [{ id: Date.now(), prompt: '', image: null }];
let aspectRatio: '16:9' | '9:16' = '16:9';


let loadingMessageInterval: number;

const loadingMessages = [
    "Animating the first scene...",
    "Stitching scenes together...",
    "Directing the digital actors...",
    "Rendering the final cut...",
    "Adding cinematic flair...",
    "This can take a few minutes, hang tight!",
];

function handleSceneImageUpload(event: Event, sceneId: number) {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith('image/')) {
        error = "Please upload a valid image file (e.g., PNG, JPEG).";
        render();
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        const scene = scenes.find(s => s.id === sceneId);
        if (scene) {
            scene.image = {
                base64: e.target?.result as string,
                mimeType: file.type,
            };
            error = null;
            render();
        }
    };
    reader.onerror = () => {
        error = "Failed to read the image file.";
        render();
    };
    reader.readAsDataURL(file);
}

function handlePromptChange(event: Event, sceneId: number) {
    const target = event.target as HTMLTextAreaElement;
    const scene = scenes.find(s => s.id === sceneId);
    if (scene) {
        scene.prompt = target.value;
    }
}

function handleAddScene() {
    scenes.push({ id: Date.now(), prompt: '', image: null });
    render();
}

function handleRemoveScene(sceneId: number) {
    if (scenes.length > 1) {
        scenes = scenes.filter(s => s.id !== sceneId);
        render();
    }
}

async function handleGenerate() {
    const hasContent = scenes.some(s => s.prompt || s.image);
    if (!hasContent) {
        error = "Please enter a prompt or upload an image in at least one scene.";
        render();
        return;
    }

    // Validate that all extension scenes have a prompt
    if (scenes.length > 1) {
        const firstEmptyExtensionScene = scenes.findIndex((scene, index) => index > 0 && !scene.prompt.trim());
        if (firstEmptyExtensionScene > 0) {
            error = `Scene ${firstEmptyExtensionScene + 1} must have a prompt to describe how the animation should continue.`;
            render();
            return;
        }
    }

    isLoading = true;
    error = null;
    generatedVideoUrl = null;
    render();

    try {
        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY! });
        let finalOperation: any = null;

        const isMultiScene = scenes.length > 1;

        for (let i = 0; i < scenes.length; i++) {
            const scene = scenes[i];
            
            const soundSuffix = "with cinematic sound effects and a fitting musical score.";
            let enhancedPrompt = scene.prompt.trim();
            if (enhancedPrompt) {
                enhancedPrompt = `${enhancedPrompt}, ${soundSuffix}`;
            } else {
                enhancedPrompt = soundSuffix;
            }
            
            const payload: any = {
                // Use the more capable model for multi-scene generation
                model: isMultiScene ? 'veo-3.1-generate-preview' : 'veo-3.1-fast-generate-preview',
                prompt: enhancedPrompt,
                config: {
                    numberOfVideos: 1,
                    // Extension requires 720p
                    resolution: isMultiScene ? '720p' : '1080p', 
                    aspectRatio: aspectRatio
                }
            };
            
            if (i === 0) { // First scene
                if (scene.image) {
                    payload.image = {
                        imageBytes: scene.image.base64.split(',')[1],
                        mimeType: scene.image.mimeType,
                    };
                }
            } else { // Subsequent scenes (extension)
                payload.video = finalOperation.response?.generatedVideos?.[0]?.video;
                if (!payload.video) {
                    throw new Error("Could not get previous video to extend. Generation failed.");
                }
            }

            let currentOperation = await ai.models.generateVideos(payload);

            while (!currentOperation.done) {
                await new Promise(resolve => setTimeout(resolve, 10000));
                currentOperation = await ai.operations.getVideosOperation({ operation: currentOperation });
            }
            
            if (currentOperation.error) {
                throw new Error(`Scene ${i + 1} generation failed: ${currentOperation.error.message}`);
            }

            if (!currentOperation.response?.generatedVideos?.[0]?.video) {
                throw new Error(`Scene ${i + 1} generation succeeded but did not return a valid video.`);
            }

            finalOperation = currentOperation;
        }

        const downloadLink = finalOperation.response?.generatedVideos?.[0]?.video?.uri;
        if (!downloadLink) {
            throw new Error("Video generation failed. No video URI was returned.");
        }

        const videoResponse = await fetch(`${downloadLink}&key=${process.env.API_KEY}`);
        if (!videoResponse.ok) {
            throw new Error(`Failed to fetch video: ${videoResponse.statusText}`);
        }
        const videoBlob = await videoResponse.blob();
        generatedVideoUrl = URL.createObjectURL(videoBlob);

    } catch (e: any) {
        console.error(e);
        const errorMessage = (e && e.message) ? e.message : "An unknown error occurred.";

        if (errorMessage.includes("Requested entity was not found")) {
            error = "Your API key is invalid. Please select a new one to continue.";
            apiKeySelected = false; // Reset state to show key selection again
        } else if (errorMessage.includes("exceeded your current quota")) {
            error = `You've exceeded your API request quota. Please check your plan and billing details, or try again later. For more information, see the <a href="https://ai.google.dev/gemini-api/docs/rate-limits" target="_blank" rel="noopener noreferrer">rate limits documentation</a>.`;
        } else {
            error = errorMessage;
        }
    } finally {
        isLoading = false;
        clearInterval(loadingMessageInterval);
        render();
    }
}

async function handleSelectKey() {
    await window.aistudio.openSelectKey();
    apiKeySelected = true;
    error = null; // Clear any previous errors
    render();
}

function handleGenerateNew() {
    generatedVideoUrl = null;
    error = null;
    scenes = [{ id: Date.now(), prompt: '', image: null }];
    aspectRatio = '16:9';
    render();
}

function render() {
    const app = document.getElementById('app')!;
    if (!app) return;

    if (!apiKeySelected) {
        app.innerHTML = `
            <div class="api-key-container">
                <h2>Welcome to Cartoon Labs!</h2>
                <p>To start generating videos, please select your Google AI API key.</p>
                <p>Note: Video generation is a billable feature. For more information, please see the <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noopener noreferrer">billing documentation</a>.</p>
                <button id="select-key-button">Select API Key</button>
                ${error ? `<p class="error-message" style="margin-top: 1rem;">${error}</p>` : ''}
            </div>
        `;
        document.getElementById('select-key-button')?.addEventListener('click', handleSelectKey);
        return;
    }

    let resultHtml = '';
    if (isLoading) {
        resultHtml = `
            <div class="loader">
                <div class="spinner"></div>
                <p id="loading-message"></p>
            </div>
        `;
    } else if (error) {
        resultHtml = `<div class="error-message">${error}</div>`;
    } else if (generatedVideoUrl) {
        resultHtml = `
            <div class="video-wrapper">
                <video controls autoplay loop muted src="${generatedVideoUrl}" aria-label="Generated cartoon video"></video>
                <div class="result-actions">
                    <a href="${generatedVideoUrl}" download="cartoon-labs-video.mp4" class="button-secondary">Download Video</a>
                    <button id="generate-new-button">Generate New Video</button>
                </div>
            </div>
        `;
    }

    const scenesHtml = scenes.map((scene, index) => {
        let imageUploadHtml = '';
        if (index === 0) { // Only allow image upload for the first scene
            if (scene.image) {
                imageUploadHtml = `
                    <div class="image-preview">
                        <img src="${scene.image.base64}" alt="Uploaded preview for scene ${index + 1}">
                        <button class="remove-image-button" data-scene-id="${scene.id}" aria-label="Remove image">&times;</button>
                    </div>
                `;
            } else {
                imageUploadHtml = `
                    <div class="image-upload-container">
                        <label for="image-upload-input-${scene.id}" class="button-secondary">Add Image</label>
                        <input type="file" id="image-upload-input-${scene.id}" data-scene-id="${scene.id}" accept="image/png,image/jpeg" class="sr-only">
                        <p class="scene-note">Add a starting image for your animation.</p>
                    </div>
                `;
            }
        } else {
             imageUploadHtml = `<p class="scene-note">This scene will animate from the previous one.</p>`;
        }

        return `
            <div class="scene-block" id="scene-block-${scene.id}">
                <div class="scene-header">
                    <h3>Scene ${index + 1}</h3>
                    ${scenes.length > 1 ? `<button class="remove-scene-button" data-scene-id="${scene.id}" aria-label="Remove Scene ${index + 1}">&times;</button>` : ''}
                </div>
                ${imageUploadHtml}
                <div class="prompt-container">
                    <label for="prompt-input-${scene.id}" class="sr-only">Enter a prompt for Scene ${index + 1}</label>
                    <textarea id="prompt-input-${scene.id}" data-scene-id="${scene.id}" placeholder="Describe what happens in this scene..." ${isLoading ? 'disabled' : ''}>${scene.prompt}</textarea>
                </div>
            </div>
        `;
    }).join('');
    
    app.innerHTML = `
        <header>
            <h1>Cartoon Labs</h1>
            <p>Bring your ideas to life with AI-powered cartoon generation!</p>
        </header>
        <main>
            <div class="input-area" role="form" aria-labelledby="form-label">
                <div id="form-label" class="sr-only">Video Generation Controls</div>
                <div class="aspect-ratio-selector" role="radiogroup" aria-labelledby="aspect-ratio-label">
                    <span id="aspect-ratio-label" class="sr-only">Video Orientation</span>
                    <label>
                        <input type="radio" name="aspect-ratio" value="16:9" ${aspectRatio === '16:9' ? 'checked' : ''} class="sr-only">
                        <span>Landscape</span>
                    </label>
                    <label>
                        <input type="radio" name="aspect-ratio" value="9:16" ${aspectRatio === '9:16' ? 'checked' : ''} class="sr-only">
                        <span>Portrait</span>
                    </label>
                </div>
                ${scenes.length > 1 ? '<p class="multiscene-note">Multi-scene animations are generated at 720p.</p>' : ''}
                <div class="scenes-container">${scenesHtml}</div>
                <button id="add-scene-button" class="button-secondary" ${isLoading ? 'disabled' : ''}>+ Add Scene</button>
                <button id="generate-button" ${isLoading ? 'disabled' : ''}>
                    ${isLoading ? 'Generating...' : `Generate ${scenes.length > 1 ? 'Animation' : 'Video'}`}
                </button>
            </div>
            <div id="result-container" class="result-container" aria-live="polite">
                ${resultHtml}
            </div>
        </main>
    `;

    document.getElementById('generate-button')?.addEventListener('click', handleGenerate);
    document.getElementById('generate-new-button')?.addEventListener('click', handleGenerateNew);
    document.getElementById('add-scene-button')?.addEventListener('click', handleAddScene);
    
    document.querySelectorAll('.remove-scene-button').forEach(button => {
        button.addEventListener('click', (e) => handleRemoveScene(parseInt((e.currentTarget as HTMLElement).dataset.sceneId!)));
    });

    document.querySelectorAll('.remove-image-button').forEach(button => {
        button.addEventListener('click', (e) => {
             const sceneId = parseInt((e.currentTarget as HTMLElement).dataset.sceneId!);
             const scene = scenes.find(s => s.id === sceneId);
             if (scene) {
                scene.image = null;
                render();
             }
        });
    });

    document.querySelectorAll('input[type="file"]').forEach(input => {
        input.addEventListener('change', (e) => handleSceneImageUpload(e, parseInt((e.currentTarget as HTMLElement).dataset.sceneId!)));
    });

    document.querySelectorAll('textarea').forEach(textarea => {
        textarea.addEventListener('input', (e) => handlePromptChange(e, parseInt((e.currentTarget as HTMLElement).dataset.sceneId!)));
    });

    document.querySelectorAll('input[name="aspect-ratio"]').forEach(radio => {
        radio.addEventListener('change', (event) => {
            const target = event.target as HTMLInputElement;
            aspectRatio = target.value as '16:9' | '9:16';
        });
    });

    if (isLoading) {
        const loadingMessageEl = document.getElementById('loading-message');
        if (loadingMessageEl) {
            let messageIndex = 0;
            loadingMessageEl.textContent = loadingMessages[messageIndex];
            loadingMessageInterval = window.setInterval(() => {
                messageIndex = (messageIndex + 1) % loadingMessages.length;
                loadingMessageEl.textContent = loadingMessages[messageIndex];
            }, 4000);
        }
    }
}

async function main() {
    try {
        apiKeySelected = await window.aistudio.hasSelectedApiKey();
    } catch(e) {
        console.error("Could not check for API key", e);
        apiKeySelected = false; // Assume no key if check fails
    }
    render();
}

main();