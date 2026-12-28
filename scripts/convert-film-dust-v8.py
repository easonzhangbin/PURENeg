"""One-time conversion of the pinned v8 graph for macOS. Needs coremltools 9 / onnx 1.19."""
import hashlib
from pathlib import Path

import coremltools as ct
import onnx
from coremltools.converters.mil import Builder as mb
from onnx import numpy_helper

source = Path("model.onnx")
if hashlib.sha256(source.read_bytes()).hexdigest() != "cc800dc64b43312a8f31e89368c708805136e2b28443da5add10ab5d4a4581d2":
    raise ValueError("Expected gradusnikov/film-dust v0.8.0 (r35-balanced-v8)")
graph = onnx.load(source, load_external_data=False).graph


@mb.program(input_specs=[mb.TensorSpec(shape=(1, 3, 512, 512))], opset_version=ct.target.macOS14)
def program(rgb):
    values = {t.name: numpy_helper.to_array(t) for t in graph.initializer}
    values["rgb"] = rgb
    for node in graph.node:
        op = node.op_type
        attrs = {a.name: onnx.helper.get_attribute_value(a) for a in node.attribute}
        args = [values[key] if key else None for key in node.input]
        x = args[0] if args else None
        if op == "Constant":
            y = numpy_helper.to_array(attrs["value"])
            if not y.ndim:
                y = y.item()
        elif op == "Conv":
            y = mb.conv(x=x, weight=args[1], bias=args[2], pad_type="same", dilations=attrs["dilations"])
        elif op == "MaxPool":
            y = mb.max_pool(x=x, pad_type="valid", kernel_sizes=attrs["kernel_shape"], strides=attrs["strides"])
        elif op == "Resize":
            scale = float(args[2][2])
            y = mb.upsample_nearest_neighbor(x=x, scale_factor_height=scale, scale_factor_width=scale)
        elif op == "Slice":
            y = mb.slice_by_index(x=x, begin=[0, int(args[1][0]), 0, 0], end=[1, int(args[2][0]), *x.shape[2:]])
        elif op == "Clip":
            y = mb.clip(x=x, alpha=args[1], beta=args[2] if args[2] is not None else 1.0)
        elif op == "Concat":
            y = mb.concat(values=args, axis=attrs["axis"])
        elif op in ("Mul", "Add", "Sub"):
            y = getattr(mb, op.lower())(x=x, y=args[1])
        elif op in ("Log", "Relu", "Sigmoid"):
            y = mb.sigmoid(x=x, name="confidence") if op == "Sigmoid" else getattr(mb, op.lower())(x=x)
        else:
            raise ValueError(op)
        values[node.output[0]] = y
    return values["confidence"]


model = ct.convert(program, convert_to="mlprogram", minimum_deployment_target=ct.target.macOS14)
model.author = "Wojciech Gradkowski and contributors"
model.license = "MIT"
model.short_description = "film-dust v0.8.0 r35-balanced-v8, 512px RGB transmission"
model.save("FilmDustV8.mlpackage")
