// Ported from the legacy app
// (src/page-components/erp/email/EmailSendModal.tsx).
//
// The modal is a legacy dead stub: every input is commented out (the
// send action was never implemented — the commented block is a
// product-creation copy-paste) and nothing in the ported pages opens it
// (the pencil Tab that used to toggle it is commented out in the legacy
// pages too). Ported faithfully, dead parts included.
//
// Recorded deviation (stage D): the hardcoded Polish title/button
// strings became i18n keys `send_email` / `send` (pl values carry the
// legacy strings verbatim).
import { useState } from "react"

import { IconPlus } from "@tabler/icons-react"

import Button from "@/components/ui/Button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/Dialog"
import { useTranslation } from "@bluevoid/i18n"

interface EmailSendModalProps {
  opened: boolean;
  onClose: (id?: number) => void;
}

const EmailSendModal = ({ opened, onClose }: EmailSendModalProps) => {
  const [error] = useState<string | null>(null)
  const t = useTranslation()
  // const { mutate: createEmail } = trpc.product.create.useMutation({
  //   onSuccess(data) {
  //     //void  router.push(`/erp/product/${data.id}`)
  //     onClose(data.id);
  //   },
  //   onError(error) {
  //     setError("Produkt o takiej nazwie już istnieje.");
  //   },
  // });

  // useEffect(() => {
  //   if (!opened) {
  //     setEmailName("Produkt");
  //     // setTemplate(null);
  //     setError(null);
  //   }
  // }, [opened]);

  return (
    <Dialog open={opened} onOpenChange={() => onClose()}>
      <DialogContent>
        <DialogTitle>{t.send_email}</DialogTitle>
        <div className="flex flex-col gap-2">
          {/* <EditableApiEntry
            label="Szablon"
            entryName="products"
            Element={EmailListItem}
            onSubmit={setTemplate}
            value={template}
            allowClearr
            listProps={{ defaultSearch: "Szablon", filterKeys: ["username"] }}
          />
          <EditableText
            label="Nazwa użytkownika"
            onSubmit={(val) => {
              val && setEmailName(val);
            }}
            value={productName}
            required
          /> */}

          <Button
            onClick={() => {
              // if (productName.length == 0)
              //   return setError("Musisz podać nie pustą nazwę produktu");
              // const new_mail = {
              // };
              // createMail({  });
            }}
            className="mt-4"
          >
            <IconPlus />
            {t.send}
          </Button>
          <div className="text-red-600">{error}</div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default EmailSendModal