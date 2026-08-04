import { ModelRegistry } from '@huggingface/transformers';

for (const model of ['onnx-community/ormbg-ONNX', 'onnx-community/whisper-tiny']) {
  const dtypes = await ModelRegistry.get_available_dtypes(model);
  console.log(`${model}: ${dtypes.join(', ')}`);
}
