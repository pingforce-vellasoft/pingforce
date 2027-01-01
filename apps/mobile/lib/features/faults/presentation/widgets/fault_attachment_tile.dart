import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../../../injection_container.dart';
import '../../data/faults_remote_data_source.dart';

/// One attachment of a fault: a photo that opens full size on tap, or a file
/// icon for anything that is not a picture.
class FaultAttachmentTile extends StatefulWidget {
  const FaultAttachmentTile({super.key, required this.url});

  final String url;

  @override
  State<FaultAttachmentTile> createState() => _FaultAttachmentTileState();
}

class _FaultAttachmentTileState extends State<FaultAttachmentTile> {
  late final Future<Uint8List> _bytes = sl<FaultsRemoteDataSource>()
      .downloadAttachment(widget.url);

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: Theme.of(context).colorScheme.surfaceContainerHigh,
      child: FutureBuilder<Uint8List>(
        future: _bytes,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const Icon(Icons.broken_image_rounded);
          }
          final bytes = snapshot.data;
          if (bytes == null) {
            return const Center(child: CircularProgressIndicator());
          }
          return InkWell(
            onTap: () => showDialog<void>(
              context: context,
              builder: (_) => Dialog(
                child: InteractiveViewer(child: _image(bytes, BoxFit.contain)),
              ),
            ),
            child: _image(bytes, BoxFit.cover),
          );
        },
      ),
    );
  }

  Widget _image(Uint8List bytes, BoxFit fit) => Image.memory(
    bytes,
    fit: fit,
    semanticLabel: 'Attachment',
    errorBuilder: (_, _, _) => const Icon(Icons.insert_drive_file_rounded),
  );
}
